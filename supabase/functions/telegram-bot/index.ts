// Telegram bot for the XAUUSD Trading Machine, running as a Supabase Edge Function.
//
// Two kinds of requests:
//  1. Telegram itself (webhook). It proves itself with the X-Telegram-Bot-Api-Secret-Token header.
//  2. The website's admin pages (status, connect, test). They send the signed-in admin's JWT;
//     the database checks that the person is an admin.
//
// Secrets (Supabase → Edge Functions → Secrets): TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET.
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TOKEN = (Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "").trim();
const SECRET = (Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "").trim();
const API = (Deno.env.get("TELEGRAM_API_BASE") ?? "https://api.telegram.org").trim();
const PUBLIC_URL = (Deno.env.get("BOT_PUBLIC_URL") ?? `${SUPABASE_URL}/functions/v1/telegram-bot`).trim();

type Lang = "en" | "so" | "ar";
const lang = (code?: string): Lang => (code?.startsWith("so") ? "so" : code?.startsWith("ar") ? "ar" : "en");
const TEXT: Record<string, Record<Lang, string>> = {
  linked: {
    en: "✅ Your Telegram is linked. Signals will arrive here while your subscription is active.",
    so: "✅ Telegram-kaaga waa la xiray. Signals-ku halkan ayay imaanayaan inta rukunkaagu firfircoon yahay.",
    ar: "✅ تم ربط تيليجرام. ستصلك الإشارات هنا طالما اشتراكك نشط.",
  },
  used: {
    en: "This link was already used. Open your dashboard and press Connect Telegram again.",
    so: "Link-gan hore ayaa loo isticmaalay. Fur dashboard-kaaga oo mar kale riix Ku xir Telegram.",
    ar: "تم استخدام هذا الرابط من قبل. افتح لوحة التحكم واضغط ربط تيليجرام مرة أخرى.",
  },
  expired: {
    en: "This link has expired. Open your dashboard and press Connect Telegram again.",
    so: "Link-gan waqtigiisii wuu dhacay. Fur dashboard-kaaga oo mar kale riix Ku xir Telegram.",
    ar: "انتهت صلاحية هذا الرابط. افتح لوحة التحكم واضغط ربط تيليجرام مرة أخرى.",
  },
  invalid: {
    en: "This link is not valid. Open your dashboard and press Connect Telegram.",
    so: "Link-gan sax ma aha. Fur dashboard-kaaga oo riix Ku xir Telegram.",
    ar: "هذا الرابط غير صالح. افتح لوحة التحكم واضغط ربط تيليجرام.",
  },
  taken: {
    en: "This Telegram account is already linked to another website account.",
    so: "Akoonkan Telegram wuxuu horay ugu xiran yahay akoon kale oo website-ka ah.",
    ar: "حساب تيليجرام هذا مربوط بالفعل بحساب آخر في الموقع.",
  },
  help: {
    en: "To receive signals, log in on the website, open Dashboard → XAUUSD and press Connect Telegram.\n\n/status shows your subscription.",
    so: "Si aad signals u hesho, ku gal website-ka, fur Dashboard → XAUUSD oo riix Ku xir Telegram.\n\n/status wuxuu muujiyaa rukunkaaga.",
    ar: "لتلقي الإشارات، سجّل الدخول في الموقع وافتح لوحة التحكم ← XAUUSD واضغط ربط تيليجرام.\n\n/status يعرض اشتراكك.",
  },
  notLinked: {
    en: "This Telegram is not linked yet. Open Dashboard → XAUUSD on the website and press Connect Telegram.",
    so: "Telegram-kan weli lama xirin. Website-ka ka fur Dashboard → XAUUSD oo riix Ku xir Telegram.",
    ar: "تيليجرام هذا غير مربوط بعد. افتح لوحة التحكم ← XAUUSD في الموقع واضغط ربط تيليجرام.",
  },
  active: { en: "✅ Subscription active until", so: "✅ Rukunku wuu furan yahay ilaa", ar: "✅ الاشتراك نشط حتى" },
  inactive: {
    en: "Your account is linked, but there is no active subscription. Choose a plan on the website.",
    so: "Akoonkaagu waa ku xiran yahay, laakiin rukun firfircoon ma jiro. Website-ka ka dooro qorshe.",
    ar: "حسابك مربوط، لكن لا يوجد اشتراك نشط. اختر خطة من الموقع.",
  },
  error: { en: "Something went wrong. Please try again later.", so: "Khalad ayaa dhacay. Fadlan mar dambe isku day.", ar: "حدث خطأ. يُرجى المحاولة لاحقاً." },
  test: { en: "✅ Test message from the Trading Machine. The bot is working.", so: "✅ Fariin tijaabo ah oo ka timid Mashiinka Ganacsiga. Bot-ku wuu shaqaynayaa.", ar: "✅ رسالة تجريبية من آلة التداول. البوت يعمل." },
};
const text = (key: string, l: Lang) => TEXT[key]?.[l] ?? TEXT.error[l];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function tg<T = unknown>(method: string, body: Record<string, unknown> = {}): Promise<{ ok: boolean; result?: T; description?: string }> {
  if (!TOKEN) return { ok: false, description: "no token" };
  try {
    const response = await fetch(`${API}/bot${TOKEN}/${method}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
    });
    return await response.json();
  } catch (error) {
    console.error("telegram", method, (error as Error).message);
    return { ok: false, description: "network" };
  }
}
const send = (chatId: number, body: string, replyMarkup?: Record<string, unknown>) => tg("sendMessage", { chat_id: chatId, text: body, parse_mode: "HTML", disable_web_page_preview: true, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) });

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

type Update = { message?: { text?: string; chat?: { id: number; type?: string }; from?: { id: number; username?: string; language_code?: string; is_bot?: boolean } }; callback_query?: { id: string; data?: string; from?: { id: number; is_bot?: boolean }; message?: { chat?: { id: number; type?: string } } } };

async function adminMachineReport(chat: number, telegramUserId: number, symbol: "BTCUSD" | "XAUUSD") {
  if (!SERVICE_ROLE_KEY) { await send(chat, "⚠️ Machine status service unavailable."); return; }
  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: link } = await db.from("telegram_links").select("user_id").eq("telegram_user_id", telegramUserId).eq("chat_id", chat).maybeSingle();
  if (!link) { await send(chat, "⛔ Admin Telegram link lama xaqiijin. Amarkan Admin oo keliya ayaa isticmaali kara."); return; }
  const { data: profile } = await db.from("profiles").select("role").eq("id", link.user_id).maybeSingle();
  if (!profile || !["admin","super_admin"].includes(String(profile.role))) { await send(chat, "⛔ Amarkan waxaa heli kara Admin iyo Super Admin oo keliya."); return; }
  await tg("setWebhook", { url: PUBLIC_URL, secret_token: SECRET, allowed_updates: ["message", "callback_query"] });
  await tg("setMyCommands", { commands: [{ command: "start", description: "Link your account" }, { command: "status", description: "Subscription status" }, { command: "btc", description: "BTCUSD machine status (admins)" }, { command: "xauusd", description: "XAUUSD machine status (admins)" }] });
  const now=Date.now(), isBtc=symbol==="BTCUSD";
  const {data:scanner}=await db.from("worker_heartbeats").select("status,last_seen,info").eq("worker",isBtc?"crypto_signal_scanner":"signal_scanner").maybeSingle();
  const info=(scanner?.info??{}) as Record<string,any>;
  const { data: btcSetting } = isBtc ? await db.from("machine_settings").select("value").eq("key", "btc").maybeSingle() : { data: null };
  const btcConfig = (btcSetting?.value ?? {}) as Record<string, unknown>;
  const visibility = btcConfig.visibility === "public" ? "public" : "private";
  const switchValue = (key: string, fallback = false) => btcConfig[key] === undefined ? fallback : btcConfig[key] === true;
  const switchButton = (label: string, key: string, fallback = false) => ({
    text: `${switchValue(key, fallback) ? "🟢" : "⚪"} ${label}: ${switchValue(key, fallback) ? "ON" : "OFF"}`,
    callback_data: `btcset:${key}:${switchValue(key, fallback) ? "0" : "1"}`,
  });
  const refreshKeyboard = isBtc
    ? { inline_keyboard: [
        [{ text: visibility === "private" ? "● Private" : "Private", callback_data: "btcvis:private" }, { text: visibility === "public" ? "● Public" : "Public", callback_data: "btcvis:public" }],
        [switchButton("Day Trade", "day_trade_enabled", true), switchButton("Scalp", "scalp_enabled", true)],
        [switchButton("Admin Telegram", "admin_telegram_enabled", true)],
        [switchButton("Member Telegram", "member_telegram_enabled")],
        [switchButton("Customer Delivery", "customer_delivery_enabled")],
        [switchButton("Execution", "execution_enabled")],
        [{ text: "↻ Refresh", callback_data: `refresh:${symbol}` }],
      ] }
    : { inline_keyboard: [[{ text: "↻ Refresh", callback_data: `refresh:${symbol}` }]] };
  const lines: string[] = [isBtc ? "🪙 <b>BTCUSD · ADMIN CONTROLS</b>" : "🥇 <b>XAUUSD · SETUP</b>"];
  if (isBtc) {
    lines.push(`Visibility mode: <b>${visibility.toUpperCase()}</b>`);
    lines.push(`Day Trade: ${switchValue("day_trade_enabled", true) ? "ON" : "OFF"} · Scalp: ${switchValue("scalp_enabled", true) ? "ON" : "OFF"}`);
    lines.push(`Admin Telegram: ${switchValue("admin_telegram_enabled", true) ? "ON" : "OFF"} · Member Telegram: ${switchValue("member_telegram_enabled") ? "ON" : "OFF"}`);
    lines.push(`Customer Delivery: ${switchValue("customer_delivery_enabled") ? "ON" : "OFF"} · Execution: ${switchValue("execution_enabled") ? "ON" : "OFF"}`);
    lines.push("Member/customer delivery needs licensed distribution; execution needs a configured broker adapter.");
  }
  if (isBtc) {
    const [{data:dayBeat},{data:scalpBeat},{data:openTrades}] = await Promise.all([
      db.from("worker_heartbeats").select("status,last_seen,info").eq("worker","btc_day_trade").maybeSingle(),
      db.from("worker_heartbeats").select("status,last_seen,info").eq("worker","btc_scalp").maybeSingle(),
      db.from("btc_research_trades").select("setup_type,direction,entry,sl,tp,rr,opened_at").eq("status","OPEN").order("opened_at"),
    ]);
    const renderProgress=(label:string,beat:any)=>{
      const state=(beat?.info??{}) as Record<string,any>;
      const checks=Array.isArray(state.checks)?state.checks as {label:string;ok:boolean;detail:string}[]:[];
      const ready=Number(state.progress??checks.filter(c=>c.ok).length);
      const required=Number(state.required??7);
      lines.push("",`<b>${label} · ${ready}/${required}</b> ${beat?.status==="ready"?"✅ READY":beat?.status==="off"?"⏸ OFF":beat?.status==="paused"?"⏸ PAUSED":"⏳ SCANNING"}`);
      const direction=state.direction==="buy"?"BUY BIAS":state.direction==="sell"?"SELL BIAS":"UNCONFIRMED";
      lines.push(`Direction: <b>${direction}</b>`);
      const evidence=Array.isArray(state.evidence)?state.evidence as {timeframe:string;direction:string}[]:[];
      if(evidence.length) lines.push(...evidence.map(item=>`${esc(item.timeframe)}: ${String(item.direction).toUpperCase()}`));
      if(ready<required && checks.length) lines.push(...checks.filter(c=>!c.ok).map(c=>`⏳ ${esc(c.label)}`));
      if(state.trade && typeof state.trade==="object" && (state.trade as any).status==="opened") lines.push("🟢 Entry sent to private research monitoring.");
    };
    renderProgress("☀️ DAY TRADE",dayBeat);
    renderProgress("⚡ SCALP",scalpBeat);
    for(const trade of openTrades??[]){
      lines.push("",`🟢 <b>${trade.setup_type==="day_trade"?"DAY TRADE":"SCALP"} · OPEN</b>`,
        `${String(trade.direction).toUpperCase()} · Entry ${Number(trade.entry).toFixed(2)}`,
        `SL ${Number(trade.sl).toFixed(2)} · TP ${Number(trade.tp).toFixed(2)} · ${Number(trade.rr).toFixed(2)}R`);
    }
    if(!openTrades?.length) lines.push("","No BTC research trade is currently open.");
  } else {
    const raw = Array.isArray(info.setup_checks) ? info.setup_checks as {dir:number;trend:boolean;breaker:boolean;fvg:boolean;wickRejection:boolean;rangeBreak:boolean;waitingBreakout?:boolean;waitingRetest?:boolean}[] : [];
    const candidates = raw.map(stage => {
      const checks = [
        {label:"Trend",ok:stage.trend},{label:"Breaker block",ok:stage.breaker},{label:"FVG confluence",ok:stage.fvg},
        {label:"Wick rejection",ok:stage.wickRejection},{label:"Range breakout",ok:stage.rangeBreak},
      ];
      return {side:stage.dir===1?"BUY":"SELL",checks,ready:checks.filter(c=>c.ok).length};
    }).sort((a,b)=>b.ready-a.ready);
    if (scanner?.status === "market_closed") {
      lines.push("<b>⏸ MARKET CLOSED</b>", "Setup progress will resume when the market reopens.");
    } else {
      const best = candidates[0];
      const checks = best?.checks ?? [
        {label:"Trend",ok:false},{label:"Breaker block",ok:false},{label:"FVG confluence",ok:false},
        {label:"Wick rejection",ok:false},{label:"Range breakout",ok:false},
      ];
      const ready = best?.ready ?? 0;
      lines.push(`<b>${best?.side ?? "SETUP"} · ${ready}/5</b> ${ready===5 ? "✅ READY" : "⏳ IN PROGRESS"}`);
      if (ready < 5) lines.push("", "<b>Remaining</b>", ...checks.filter(c=>!c.ok).map(c=>`⏳ ${esc(c.label)}`));
    }
  }
  await send(chat,lines.join("\n"),refreshKeyboard);
}

async function handleTelegram(request: Request) {
  if (!SECRET || !sameText(request.headers.get("x-telegram-bot-api-secret-token") ?? "", SECRET)) return json({ ok: false }, 401);
  const update = (await request.json().catch(() => null)) as Update | null;
  const callback = update?.callback_query;
  if (callback) {
    if (!callback.from || callback.from.is_bot || !callback.message?.chat || callback.message.chat.type !== "private") return json({ ok: true });
    const settingMatch = /^btcset:(day_trade_enabled|scalp_enabled|admin_telegram_enabled|member_telegram_enabled|customer_delivery_enabled|execution_enabled):(0|1)$/.exec(callback.data ?? "");
    const visibilityMatch = /^btcvis:(private|public)$/.exec(callback.data ?? "");
    if (settingMatch || visibilityMatch) {
      const chat = callback.message.chat.id;
      const userId = callback.from.id;
      if (!SERVICE_ROLE_KEY) {
        await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Settings service unavailable.", show_alert: true });
        return json({ ok: true });
      }
      const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: link } = await db.from("telegram_links").select("user_id").eq("telegram_user_id", userId).eq("chat_id", chat).maybeSingle();
      const { data: profile } = link ? await db.from("profiles").select("role").eq("id", link.user_id).maybeSingle() : { data: null };
      if (!profile || !["admin", "super_admin"].includes(String(profile.role))) {
        await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Admin access required.", show_alert: true });
        return json({ ok: true });
      }
      const { data: current, error: readError } = await db.from("machine_settings").select("value").eq("key", "btc").maybeSingle();
      if (readError) {
        await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Could not load BTC settings.", show_alert: true });
        return json({ ok: true });
      }
      const currentValue = (current?.value ?? {}) as Record<string, unknown>;
      const updated = settingMatch
        ? { ...currentValue, [settingMatch[1]]: settingMatch[2] === "1" }
        : { ...currentValue, visibility: visibilityMatch![1] };
      const { error: saveError } = await db.from("machine_settings").upsert({ key: "btc", value: updated, updated_at: new Date().toISOString() }, { onConflict: "key" });
      if (saveError) {
        await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Could not save BTC setting.", show_alert: true });
        return json({ ok: true });
      }
      const changed = settingMatch ? `${settingMatch[1]} ${settingMatch[2] === "1" ? "ON" : "OFF"}` : `visibility ${visibilityMatch![1].toUpperCase()}`;
      await tg("answerCallbackQuery", { callback_query_id: callback.id, text: `Saved: ${changed}.` });
      await adminMachineReport(chat, userId, "BTCUSD");
      return json({ ok: true });
    }
    const match = /^(?:refresh):(BTCUSD|XAUUSD)$/.exec(callback.data ?? "");
    if (!match) { await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Action is not available." }); return json({ ok: true }); }
    await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Updating setup progress…" });
    await adminMachineReport(callback.message.chat.id, callback.from.id, match[1] as "BTCUSD" | "XAUUSD");
    return json({ ok: true });
  }
  const message = update?.message;
  if (!message?.from || message.from.is_bot || !message.chat || message.chat.type !== "private") return json({ ok: true });
  const l = lang(message.from.language_code);
  const chat = message.chat.id;
  const words = (message.text ?? "").trim();
  if (words.startsWith("/")) await tg("setMyCommands", { commands: [{ command: "start", description: "Link your account" }, { command: "status", description: "Subscription status" }, { command: "btc", description: "BTCUSD machine status (admins)" }, { command: "xauusd", description: "XAUUSD machine status (admins)" }] });
  const db = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  const start = /^\/start(?:@\w+)?(?:\s+(\S+))?$/.exec(words);
  if (start && start[1]) {
    const { data, error } = await db.rpc("telegram_link_account", {
      p_secret: SECRET, p_token: start[1], p_tg_user: message.from.id, p_chat: chat, p_username: message.from.username ?? null,
    });
    if (error) console.error("link", error.message);
    await send(chat, text(error ? "error" : String(data), l));
  } else if (/^\/status(?:@\w+)?$/.test(words)) {
    const { data, error } = await db.rpc("telegram_account_status", { p_secret: SECRET, p_tg_user: message.from.id });
    const status = data as { linked?: boolean; active?: boolean; ends_at?: string } | null;
    if (error || !status) await send(chat, text("error", l));
    else if (!status.linked) await send(chat, text("notLinked", l));
    else if (status.active && status.ends_at) await send(chat, `${text("active", l)} <b>${esc(new Date(status.ends_at).toUTCString().slice(5, 22))} UTC</b>`);
    else await send(chat, text("inactive", l));
  } else if (/^\/btc(?:@\w+)?$/i.test(words)) {
    await adminMachineReport(chat, message.from.id, "BTCUSD");
  } else if (/^\/xauusd(?:@\w+)?$/i.test(words)) {
    await adminMachineReport(chat, message.from.id, "XAUUSD");
  } else {
    await send(chat, text("help", l));
  }
  return json({ ok: true });
}

async function handleAdmin(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ ok: false, code: "unauthorized" }, 401);
  const db = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: user } = await db.auth.getUser(auth.slice(7));
  const { data: isAdmin } = await db.rpc("is_admin");
  if (!user?.user || isAdmin !== true) return json({ ok: false, code: "forbidden" }, 403);
  const body = (await request.json().catch(() => ({}))) as { action?: string; lang?: string };

  if (body.action === "status") {
    const [me, hook] = TOKEN ? await Promise.all([tg<{ username: string }>("getMe"), tg<{ url: string; last_error_message?: string }>("getWebhookInfo")]) : [null, null];
    return json({
      ok: true, token: Boolean(TOKEN), secret: Boolean(SECRET), username: me?.ok ? me.result?.username ?? null : null,
      webhook: Boolean(hook?.ok && hook.result?.url === PUBLIC_URL), last_error: hook?.result?.last_error_message ?? null, reachable: Boolean(me?.ok),
    });
  }
  if (body.action === "connect") {
    if (!TOKEN || !SECRET) return json({ ok: false, code: "not_set" });
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(SECRET)) return json({ ok: false, code: "bad_secret" });
    const me = await tg<{ username: string }>("getMe");
    if (!me.ok || !me.result?.username) return json({ ok: false, code: "telegram" });
    const saved = await db.rpc("admin_set_bot_secret", { p_hash: await sha256(SECRET) });
    if (saved.error) return json({ ok: false, code: "database" });
    const hook = await tg("setWebhook", { url: PUBLIC_URL, secret_token: SECRET, allowed_updates: ["message", "callback_query"], drop_pending_updates: true });
    if (!hook.ok) return json({ ok: false, code: "telegram", detail: hook.description ?? null });
    await tg("setMyCommands", { commands: [{ command: "start", description: "Link your account" }, { command: "status", description: "Subscription status" }, { command: "btc", description: "BTCUSD machine status (admins)" }, { command: "xauusd", description: "XAUUSD machine status (admins)" }] });
    const setting = await db.from("settings").upsert({ key: "telegram_bot", value: { username: me.result.username }, updated_at: new Date().toISOString() });
    if (setting.error) return json({ ok: false, code: "database" });
    return json({ ok: true, username: me.result.username });
  }
  if (body.action === "test") {
    const { data: link } = await db.from("telegram_links").select("chat_id").eq("user_id", user.user.id).maybeSingle();
    if (!link) return json({ ok: false, code: "not_linked" });
    const sent = await send(Number(link.chat_id), text("test", lang(body.lang)));
    return json({ ok: sent.ok, code: sent.ok ? undefined : "telegram" });
  }
  return json({ ok: false, code: "unknown" }, 400);
}


/** Machine-to-Telegram delivery. The machine cron secret is verified server-side; no client can choose recipients. */
async function handleMachine(request: Request) {
  if (!SERVICE_ROLE_KEY) return json({ ok: false, code: "service_unavailable" }, 503);
  const secret = request.headers.get("x-machine-secret") ?? "";
  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authorized, error: authError } = await db.rpc("machine_cron_ok", { p_secret: secret });
  if (authError || authorized !== true) return json({ ok: false }, 401);

  const body = (await request.json().catch(() => ({}))) as { action?: string; signal_id?: string; event_key?: string; state_key?: string; message?: string };
  const { data: setting } = await db.from("machine_settings").select("value").eq("key", "controls").maybeSingle();
  const controls = (setting?.value ?? {}) as Record<string, boolean>;
  if (body.action === "machine_alert") {
    if (!/^[A-Za-z0-9:._+-]{1,240}$/.test(body.event_key ?? "") || !/^[A-Za-z0-9_+:-]{1,160}$/.test(body.state_key ?? "") || typeof body.message !== "string" || body.message.length < 5 || body.message.length > 3500) return json({ ok: false, code: "bad_request" }, 400);
    if (body.state_key.startsWith("btc_")) {
      const { data: btcRow } = await db.from("machine_settings").select("value").eq("key", "btc").maybeSingle();
      const btcFlags = (btcRow?.value ?? {}) as Record<string, unknown>;
      if (btcFlags.admin_telegram_enabled === false || controls.telegram_machine_alerts !== true || controls.master !== true) {
        return json({ ok: true, skipped: "btc_admin_telegram_off", sent: 0 });
      }
    } else if (controls.telegram_machine_alerts !== true) {
      return json({ ok: true, skipped: "machine_alerts_off", sent: 0 });
    }
    let alertMessage = body.message;
    if (body.state_key === "btc_test_signal") {
      const direction = /BTCUSD\s+(BUY|SELL)/i.exec(body.message)?.[1]?.toUpperCase() ?? "BTCUSD";
      const entry = /<b>Entry:<\/b>\s*([^\n]+)/i.exec(body.message)?.[1]?.trim();
      const sl = /<b>SL:<\/b>\s*([^\n]+)/i.exec(body.message)?.[1]?.trim();
      const tp = /<b>TP:<\/b>\s*([^\n]+)/i.exec(body.message)?.[1]?.trim();
      if (entry && sl && tp) alertMessage = [`<b>🧪 BTCUSD ${direction} · 5/5</b>`, `<b>Entry:</b> ${esc(entry.replace(/^\$/, ""))}`, `<b>SL:</b> ${esc(sl.replace(/^\$/, ""))}`, `<b>TP:</b> ${esc(tp.replace(/^\$/, ""))}`].join("\n");
    }
    const { data: prior } = await db.from("machine_alert_events").select("status").eq("event_key", body.event_key).maybeSingle();
    if (prior?.status === "sent") return json({ ok: true, skipped: "duplicate", sent: 0 });
    const saved = await db.from("machine_alert_events").upsert({ event_key: body.event_key, state_key: body.state_key, message: alertMessage, status: "pending" }, { onConflict: "event_key" });
    if (saved.error) return json({ ok: false, code: "event_save_failed" }, 500);
    const { data: admins, error: adminError } = await db.from("profiles").select("id").in("role", ["admin", "super_admin"]);
    if (adminError) return json({ ok: false, code: "admin_lookup_failed" }, 500);
    const adminIds = (admins ?? []).map((row: {id:string}) => row.id);
    if (!adminIds.length) return json({ ok: false, code: "no_admins" }, 503);
    const { data: links, error: linkError } = await db.from("telegram_links").select("user_id,chat_id").in("user_id", adminIds);
    if (linkError) return json({ ok: false, code: "recipient_lookup_failed" }, 500);
    if (!links?.length) return json({ ok: false, code: "no_admin_telegram" }, 503);
    let sent = 0, failed = 0;
    for (const link of links as {user_id:string;chat_id:number}[]) { const delivery = await send(Number(link.chat_id), alertMessage); if (delivery.ok) sent++; else failed++; }
    const status = sent > 0 && failed === 0 ? "sent" : "failed";
    const { error: updateError } = await db.from("machine_alert_events").update({ status, sent_count: sent, failed_count: failed, sent_at: status === "sent" ? new Date().toISOString() : null, error: failed ? "One or more admin Telegram deliveries failed" : null }).eq("event_key", body.event_key);
    if (updateError) return json({ ok: false, code: "event_update_failed" }, 500);
    return json({ ok: status === "sent", sent, failed, eligible: links.length });
  }
  if (body.action !== "signal" || !body.signal_id || !/^[0-9a-f-]{36}$/i.test(body.signal_id)) {
    return json({ ok: false, code: "bad_request" }, 400);
  }

  if (!(controls.master && controls.auto && controls.signals && controls.telegram)) {
    return json({ ok: true, skipped: "controls_off", sent: 0 });
  }

  const [{ data: signal, error: signalError }, { data: analysis }] = await Promise.all([
    db.from("trading_signals").select("id,symbol,direction,entry,sl,tp1,tp2,tp3,created_at,status").eq("id", body.signal_id).maybeSingle(),
    db.from("signal_analysis").select("details").eq("signal_id", body.signal_id).maybeSingle(),
  ]);
  if (signalError || !signal || signal.symbol !== "XAUUSD" || signal.status !== "active") {
    return json({ ok: false, code: "signal_not_found" }, 404);
  }

  const now = new Date().toISOString();
  const [{ data: admins, error: adminError }, { data: subscriptions, error: subscriptionError }] = await Promise.all([
    db.from("profiles").select("id").in("role", ["admin", "super_admin"]),
    db.from("subscriptions").select("user_id,plan_id").eq("status", "active").lte("starts_at", now).gt("ends_at", now),
  ]);
  if (adminError || subscriptionError) return json({ ok: false, code: "recipient_lookup_failed" }, 500);
  const planIds = [...new Set((subscriptions ?? []).map((row: { plan_id: string }) => row.plan_id).filter(Boolean))];
  const { data: machinePlans, error: plansError } = planIds.length
    ? await db.from("machine_plans").select("id").in("id", planIds)
    : { data: [], error: null };
  if (plansError) return json({ ok: false, code: "machine_plan_lookup_failed" }, 500);
  const machinePlanIds = new Set((machinePlans ?? []).map((row: { id: string }) => row.id));
  const machineSubscriberIds = (subscriptions ?? [])
    .filter((row: { user_id: string; plan_id: string }) => machinePlanIds.has(row.plan_id))
    .map((row: { user_id: string }) => row.user_id);
  // Admins receive operational signals; customers receive them only with an active XAUUSD machine plan.
  const eligible = new Set<string>([
    ...((admins ?? []) as { id: string }[]).map((row) => row.id),
    ...machineSubscriberIds,
  ]);
  if (!eligible.size) return json({ ok: true, sent: 0, skipped: "no_eligible_recipients" });

  const { data: links, error: linksError } = await db.from("telegram_links").select("user_id,chat_id").in("user_id", [...eligible]);
  if (linksError) return json({ ok: false, code: "recipient_lookup_failed" }, 500);

  const details = (analysis?.details ?? {}) as {
    strategy?: string; strategies?: string[]; timeframe?: string; rr?: number;
    reasons?: string[]; session?: string; order_type?: string;
  };
  const fmt = (value: number | string | null | undefined) => value == null ? "—" : Number(value).toFixed(2);
  const strategyLabel = Array.isArray(details.strategies) && details.strategies.length
    ? details.strategies.join(" + ")
    : details.strategy ?? "XAUUSD strategy";
  const message = [
    `<b>🟡 XAUUSD ${String(signal.direction).toUpperCase()} · ${strategyLabel} · ${details.timeframe ?? "M5"}</b>`,
    `<b>Entry:</b> ${fmt(signal.entry)}`,
    `<b>SL:</b> ${fmt(signal.sl)}`,
    `<b>TP1:</b> ${fmt(signal.tp1)}`,
    ...(signal.tp2 == null ? [] : [`<b>TP2:</b> ${fmt(signal.tp2)}`]),
    ...(signal.tp3 == null ? [] : [`<b>TP3:</b> ${fmt(signal.tp3)}`]),
    ...(typeof details.rr === "number" && Number.isFinite(details.rr) ? [`<b>RR:</b> 1:${details.rr.toFixed(2)}`] : []),
  ].join("\n");

  let sent = 0, failed = 0, skipped = 0;
  for (const link of (links ?? []) as { user_id: string; chat_id: number }[]) {
    const dedupeKey = `signal:${signal.id}:${link.user_id}`;
    const { data: previousDelivery } = await db.from("telegram_deliveries").select("id,status").eq("dedupe_key", dedupeKey).maybeSingle();
    if (previousDelivery?.status === "sent") { skipped++; continue; }
    const result = await send(Number(link.chat_id), message);
    const status = result.ok ? "sent" : "failed";
    const delivery = {
      signal_id: signal.id, user_id: link.user_id, chat_id: link.chat_id,
      status, error: result.ok ? null : (result.description ?? "Telegram delivery failed").slice(0, 500),
      dedupe_key: dedupeKey,
    };
    const saved = previousDelivery
      ? await db.from("telegram_deliveries").update({ status: delivery.status, error: delivery.error }).eq("id", previousDelivery.id)
      : await db.from("telegram_deliveries").insert(delivery);
    if (saved.error) console.error("delivery log", saved.error.message);
    if (result.ok) sent++; else failed++;
  }
  return json({ ok: true, sent, failed, skipped, eligible: eligible.size });
}

Deno.serve((request) => {
  if (request.method !== "POST") return json({ ok: false }, 405);
  if (request.headers.has("x-machine-secret")) return handleMachine(request);
  return request.headers.has("x-telegram-bot-api-secret-token") ? handleTelegram(request) : handleAdmin(request);
});
