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
const send = (chatId: number, body: string) => tg("sendMessage", { chat_id: chatId, text: body, parse_mode: "HTML", disable_web_page_preview: true });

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

type Update = { message?: { text?: string; chat?: { id: number; type?: string }; from?: { id: number; username?: string; language_code?: string; is_bot?: boolean } } };

async function adminMachineReport(chat: number, telegramUserId: number, symbol: "BTCUSD" | "XAUUSD") {
  if (!SERVICE_ROLE_KEY) { await send(chat, "⚠️ Machine status service unavailable."); return; }
  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: link } = await db.from("telegram_links").select("user_id").eq("telegram_user_id", telegramUserId).eq("chat_id", chat).maybeSingle();
  if (!link) { await send(chat, "⛔ Admin Telegram link lama xaqiijin. Amarkan Admin oo keliya ayaa isticmaali kara."); return; }
  const { data: profile } = await db.from("profiles").select("role").eq("id", link.user_id).maybeSingle();
  if (!profile || !["admin","super_admin"].includes(String(profile.role))) { await send(chat, "⛔ Amarkan waxaa heli kara Admin iyo Super Admin oo keliya."); return; }
  await tg("setMyCommands", { commands: [{ command: "start", description: "Link your account" }, { command: "status", description: "Subscription status" }, { command: "btc", description: "BTCUSD machine status (admins)" }, { command: "xauusd", description: "XAUUSD machine status (admins)" }] });
  const now=Date.now(), isBtc=symbol==="BTCUSD";
  const {data:setting}=await db.from("machine_settings").select("value").eq("key","controls").maybeSingle();
  const controls=(setting?.value??{}) as Record<string,boolean>;
  const workers=isBtc?["crypto_signal_scanner","crypto_market_data"]:["signal_scanner","market_data","news_calendar"];
  const {data:beats}=await db.from("worker_heartbeats").select("worker,status,last_seen,info").in("worker",workers);
  const beat=(name:string)=>(beats??[]).find((b:any)=>b.worker===name) as any;
  const scanner=beat(isBtc?"crypto_signal_scanner":"signal_scanner"), market=beat(isBtc?"crypto_market_data":"market_data");
  const xauMarketClosed=!isBtc && ["market_closed","market_break"].includes(String(scanner?.status??""));
  const frames=isBtc?["M15","H1","H4"]:["M5","H1","H4"];
  const candles=await Promise.all(frames.map(async tf=>{
    const {data}=await db.from("market_candles").select("t").eq("symbol",symbol).eq("tf",tf).order("t",{ascending:false}).limit(1).maybeSingle();
    const ms=tf==="M5"?300000:tf==="M15"?900000:tf==="H1"?3600000:14400000;
    const close=data?.t?Date.parse(data.t)+ms:0;
    return {tf,t:data?.t??null,fresh:Boolean(close&&close<=now&&now-close<=ms*2)};
  }));
  const age=(b:any)=>b?.last_seen?Math.max(0,Math.round((now-Date.parse(b.last_seen))/60000))+"m ago":"unknown";
  const info=(scanner?.info??{}) as Record<string,any>;
  const localTime = new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Mogadishu",hour:"2-digit",minute:"2-digit",hour12:true}).format(new Date(now));
  const lines=isBtc?[
    "🪙 <b>BTCUSD · STATUS</b>",
    `🕐 ${localTime} Somalia`,
    `⚙️ Machine ${controls.master?"ON":"OFF"} · Auto ${controls.auto?"ON":"OFF"} · Scanner ${controls.scanner?"ON":"OFF"}`,
    `📡 Data: ${esc(market?.status??"unknown")} · ${age(market)}`,
    `🔎 Scanner: ${esc(scanner?.status??"unknown")} · ${age(scanner)}`,
    "",
    "<b>MARKET</b>",
    ...candles.map(c=>`${c.fresh?"🟢":"🔴"} ${c.tf} ${c.fresh?"FRESH":c.t?"STALE":"MISSING"}`)
  ]:[
    "🥇 <b>XAUUSD · MACHINE STATUS</b>",
    `🕐 ${localTime} Somalia`,
    `⚙️ Master ${controls.master?"ON":"OFF"} · Auto ${controls.auto?"ON":"OFF"} · Scanner ${controls.scanner?"ON":"OFF"}`,
    `📡 Data worker: ${esc(market?.status??"no heartbeat")} · ${age(market)}`,
    `🔎 Scanner: ${esc(scanner?.status??"no heartbeat")} · ${age(scanner)}`,
    "", "<b>MARKET DATA</b>",
    ...candles.map(c=>`${c.fresh?"🟢":xauMarketClosed&&c.t?"🟡":"🔴"} ${c.tf}: ${c.t?esc(new Date(c.t).toISOString()):"missing"} · ${c.fresh?"fresh/closed":xauMarketClosed&&c.t?"market closed; last stored candle":"stale or missing"}`)
  ];
  if(isBtc){
    const [{count},{data:instrument}]=await Promise.all([
      db.from("crypto_signal_candidates").select("id",{count:"exact",head:true}).eq("symbol","BTCUSD"),
      db.from("market_instruments").select("enabled,venue").eq("asset_class","crypto").eq("symbol","BTCUSD").maybeSingle()
    ]);
    const checks=Array.isArray(info.setup_checks)?info.setup_checks as {label:string;ok:boolean;detail:string}[]:[];
    const blockers=checks.filter(c=>!c.ok);
    lines.push("","<b>SETUP</b>");
    if(blockers.length) lines.push(...blockers.map(c=>`⏳ ${esc(c.label)}: ${esc(c.detail)}`));
    else if(checks.length) lines.push("🟢 Setup conditions met");
    else lines.push("⏳ Waiting for next complete scan");
    lines.push(`📊 Research candidates: ${count??0}`);
  } else {
    const [{data:strategy},{data:newsBeat},{data:newsSettings},{count:signalCount}]=await Promise.all([
      db.from("strategies").select("enabled,implemented,current_version").eq("key","bbr_fvg").maybeSingle(),
      db.from("worker_heartbeats").select("status,last_seen,info").eq("worker","news_calendar").maybeSingle(),
      db.from("machine_settings").select("value").eq("key","news").maybeSingle(),
      db.from("trading_signals").select("id",{count:"exact",head:true}).eq("symbol","XAUUSD")
    ]);
    const blockedSession=["Europe/London","America/New_York"].some(zone=>{
      const p=new Intl.DateTimeFormat("en-US",{timeZone:zone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now));
      const m=Number(p.find(v=>v.type==="hour")?.value??0)*60+Number(p.find(v=>v.type==="minute")?.value??0);
      return m>=480&&m<1020;
    });
    const newsMode=String((newsSettings?.value as Record<string,unknown>|null)?.mode??"protection");
    const newsReady=newsMode==="adaptive"||(newsBeat?.status==="ok"&&now-Date.parse(newsBeat.last_seen)<900000);
    lines.push("","<b>BBR + FVG · M5 SETUP</b>",
      `${strategy?.enabled&&strategy.implemented?"🟢":"🔴"} Strategy enabled/implemented: ${strategy?.enabled&&strategy.implemented?"YES":"NO"}`,
      `${blockedSession?"⏳":"🟢"} London/New York time filter: ${blockedSession?"blocked during session":"outside blocked hours"}`,
      `${candles.every(c=>c.fresh)?"🟢":xauMarketClosed&&candles.every(c=>c.t)?"🟡":"🔴"} M5/H1/H4 candles: ${candles.every(c=>c.fresh)?"fresh":xauMarketClosed&&candles.every(c=>c.t)?"market closed; latest history retained":"missing/stale"}`,
      `${newsReady?"🟢":"⏳"} News calendar: ${newsReady?"recently updated":"not confirmed fresh"}`,
      `🔎 Latest scan result: ${esc(String(info.result??scanner?.status??"unknown"))}`,
      `🧩 BBR/FVG pattern: ${xauMarketClosed?"not evaluated; market closed":info.setup_candle?"detected":"not detected on latest completed scan"}`,
      `📈 XAUUSD signal records: ${signalCount??0}`,
      "<i>Read-only status. No trade or signal is created by this command.</i>");
    const stages = Array.isArray(info.setup_checks) ? info.setup_checks as {dir:number;trend:boolean;breaker:boolean;fvg:boolean;wickRejection:boolean;rangeBreak:boolean;waitingBreakout:boolean;waitingRetest:boolean}[] : [];
    if (!xauMarketClosed && stages.length) {
      lines.push("", "<b>LIVE BBR/FVG STAGES</b>");
      for (const stage of stages) {
        const side = stage.dir === 1 ? "BUY" : "SELL";
        const checks = [
          ["Trend bias", stage.trend], ["Breaker block", stage.breaker], ["FVG near breaker", stage.fvg],
          ["Wick rejection", stage.wickRejection], ["Range breakout", stage.rangeBreak],
        ] as [string, boolean][];
        lines.push(`<b>${side}</b>`, ...checks.map(([label,ok]) => `${ok?"🟢":"⏳"} ${label}`));
        if (stage.waitingBreakout) lines.push("⏳ Range break is still pending");
        if (stage.waitingRetest) lines.push("🟢 Break confirmed · waiting for retest");
      }
    } else if (!xauMarketClosed) {
      lines.push("", "⏳ Detailed BBR/FVG stages will appear after the next completed M5 scan.");
    }
  }
  await send(chat,lines.join("\n"));
}

async function handleTelegram(request: Request) {
  if (!SECRET || !sameText(request.headers.get("x-telegram-bot-api-secret-token") ?? "", SECRET)) return json({ ok: false }, 401);
  const update = (await request.json().catch(() => null)) as Update | null;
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
    const hook = await tg("setWebhook", { url: PUBLIC_URL, secret_token: SECRET, allowed_updates: ["message"], drop_pending_updates: true });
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
    if (controls.telegram_machine_alerts !== true) return json({ ok: true, skipped: "machine_alerts_off", sent: 0 });
    const { data: prior } = await db.from("machine_alert_events").select("status").eq("event_key", body.event_key).maybeSingle();
    if (prior?.status === "sent") return json({ ok: true, skipped: "duplicate", sent: 0 });
    const saved = await db.from("machine_alert_events").upsert({ event_key: body.event_key, state_key: body.state_key, message: body.message, status: "pending" }, { onConflict: "event_key" });
    if (saved.error) return json({ ok: false, code: "event_save_failed" }, 500);
    const { data: admins, error: adminError } = await db.from("profiles").select("id").in("role", ["admin", "super_admin"]);
    if (adminError) return json({ ok: false, code: "admin_lookup_failed" }, 500);
    const adminIds = (admins ?? []).map((row: {id:string}) => row.id);
    if (!adminIds.length) return json({ ok: false, code: "no_admins" }, 503);
    const { data: links, error: linkError } = await db.from("telegram_links").select("user_id,chat_id").in("user_id", adminIds);
    if (linkError) return json({ ok: false, code: "recipient_lookup_failed" }, 500);
    if (!links?.length) return json({ ok: false, code: "no_admin_telegram" }, 503);
    let sent = 0, failed = 0;
    for (const link of links as {user_id:string;chat_id:number}[]) { const delivery = await send(Number(link.chat_id), body.message); if (delivery.ok) sent++; else failed++; }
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
    db.from("trading_signals").select("id,symbol,direction,entry,sl,tp1,created_at,status").eq("id", body.signal_id).maybeSingle(),
    db.from("signal_analysis").select("details").eq("signal_id", body.signal_id).maybeSingle(),
  ]);
  if (signalError || !signal || signal.symbol !== "XAUUSD" || signal.status !== "active") {
    return json({ ok: false, code: "signal_not_found" }, 404);
  }

  const now = new Date().toISOString();
  const [{ data: admins }, { data: subscriptions }] = await Promise.all([
    db.from("profiles").select("id").in("role", ["admin", "super_admin"]),
    db.from("subscriptions").select("user_id").eq("status", "active").lte("starts_at", now).gt("ends_at", now),
  ]);
  const eligible = new Set<string>([
    ...((admins ?? []) as { id: string }[]).map((row) => row.id),
    ...((subscriptions ?? []) as { user_id: string }[]).map((row) => row.user_id),
  ]);
  if (!eligible.size) return json({ ok: true, sent: 0, skipped: "no_eligible_recipients" });

  const { data: links, error: linksError } = await db.from("telegram_links").select("user_id,chat_id").in("user_id", [...eligible]);
  if (linksError) return json({ ok: false, code: "recipient_lookup_failed" }, 500);

  const details = (analysis?.details ?? {}) as { strategy?: string; timeframe?: string; rr?: number; reasons?: string[]; session?: string; order_type?: string };
  const fmt = (value: number | string | null) => value === null ? "—" : Number(value).toFixed(2);
  const message = [
    `<b>🟡 XAUUSD ${String(signal.direction).toUpperCase()} LIMIT SIGNAL</b>`,
    "",
    `<b>Entry:</b> ${fmt(signal.entry)}`,
    `<b>Stop Loss:</b> ${fmt(signal.sl)}`,
    `<b>Take Profit:</b> ${fmt(signal.tp1)}`,
    `<b>Risk / Reward:</b> 1:${Number(details.rr ?? 3).toFixed(2)}`,
    "",
    `<b>Strategy:</b> BBR + FVG (${esc(details.timeframe ?? "M5")})`,
    `<b>Session:</b> ${esc(details.session ?? "off")}`,
    ...(Array.isArray(details.reasons) && details.reasons.length ? ["", "<b>Setup checks:</b>", ...details.reasons.map((reason) => `• ${esc(String(reason))}`)] : []),
    "",
    "<i>Signal alert only — no trade is executed by the machine. Manage risk independently.</i>",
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
