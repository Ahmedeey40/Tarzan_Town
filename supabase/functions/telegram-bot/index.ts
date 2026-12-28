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
import { chartPng, COLORS, type ChartLine, type ChartMarks } from "./chart.ts";
import { tenMinute, tierOf } from "../machine/lib/news_tier.ts";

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
    so: "Si aad signals u hesho, ku gal website-ka, fur Dashboard → XAUUSD oo riix Ku xir Telegram.\n\n/status wuxuu muujiyaa rukunkaaga.\n/backtest wuxuu bilaabaa backtesting (Admin).",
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
/** The bot's command menu; the machine checks answer admins only. */
const COMMANDS = [
  { command: "start", description: "Link your account" },
  { command: "status", description: "Subscription status" },
  { command: "mashin1", description: "AURUM TREND setup check (admins)" },
  { command: "mashin2", description: "LIQUIDITY HUNTER setup check (admins)" },
  { command: "mashin3", description: "NEWS RADAR check (admins)" },
  { command: "btc", description: "BTCUSD machine status (admins)" },
  { command: "xauusd", description: "XAUUSD machine status (admins)" },
  { command: "backtest", description: "Run an admin backtest (XAUUSD/BTCUSD)" },
];

/** "28/12 13:15 SO · 05:15 NY" */
const TIME_LINE = "\u0000TIME\u0000";
const twoZonesText = (at: string | number | Date) => {
  const d = new Date(at), f = (tz: string, withDay: boolean) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...(withDay ? { day: "2-digit", month: "2-digit" } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d).replace(",", "");
  return `${f("Africa/Mogadishu", true)} SO · ${f("America/New_York", false)} NY`;
};

/** The member's own clock (timezone saved at sign-in); Somalia + New York when unknown or invalid. */
const localTimeText = (at: string | number | Date, tz: string | null | undefined) => {
  if (!tz) return twoZonesText(at);
  try {
    const text = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at)).replace(",", "");
    return `${text} (${tz.split("/").pop()!.replace(/_/g, " ")})`;
  } catch {
    return twoZonesText(at);
  }
};

/** Send a photo by upload (first person) or by Telegram's file id (everybody after). Returns the file id. */
async function sendPhoto(chatId: number, photo: Uint8Array | string, caption: string): Promise<{ ok: boolean; fileId?: string; description?: string; code?: number }> {
  if (!TOKEN) return { ok: false, description: "no token" };
  try {
    let response: Response;
    if (typeof photo === "string") {
      response = await fetch(`${API}/bot${TOKEN}/sendPhoto`, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ chat_id: chatId, photo, caption, parse_mode: "HTML", protect_content: true }) });
    } else {
      const form = new FormData();
      form.set("chat_id", String(chatId)); form.set("caption", caption); form.set("parse_mode", "HTML"); form.set("protect_content", "true");
      form.set("photo", new Blob([photo as BlobPart], { type: "image/png" }), "entry.png");
      response = await fetch(`${API}/bot${TOKEN}/sendPhoto`, { method: "POST", body: form, signal: AbortSignal.timeout(20000) });
    }
    const out = await response.json() as { ok: boolean; result?: { photo?: { file_id: string }[] }; description?: string; error_code?: number };
    return { ok: out.ok, fileId: out.result?.photo?.at(-1)?.file_id, description: out.description, code: out.error_code };
  } catch (error) {
    return { ok: false, description: (error as Error).message };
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

type Update = { message?: { text?: string; chat?: { id: number; type?: string }; from?: { id: number; username?: string; language_code?: string; is_bot?: boolean } }; callback_query?: { id: string; data?: string; from?: { id: number; is_bot?: boolean }; message?: { message_id?: number; chat?: { id: number; type?: string } } } };

async function adminMachineReport(chat: number, telegramUserId: number, symbol: "BTCUSD" | "XAUUSD", messageId?: number) {
  if (!SERVICE_ROLE_KEY) { await send(chat, "⚠️ Machine status service unavailable."); return; }
  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: link } = await db.from("telegram_links").select("user_id").eq("telegram_user_id", telegramUserId).eq("chat_id", chat).maybeSingle();
  if (!link) { await send(chat, "⛔ Admin Telegram link lama xaqiijin. Amarkan Admin oo keliya ayaa isticmaali kara."); return; }
  const { data: profile } = await db.from("profiles").select("role").eq("id", link.user_id).maybeSingle();
  if (!profile || !["admin","super_admin"].includes(String(profile.role))) { await send(chat, "⛔ Amarkan waxaa heli kara Admin iyo Super Admin oo keliya."); return; }
  await tg("setMyCommands", { commands: COMMANDS });
  const now=Date.now(), isBtc=symbol==="BTCUSD";
  const {data:scanner}=await db.from("worker_heartbeats").select("status,last_seen,info").eq("worker",isBtc?"crypto_signal_scanner":"signal_scanner").maybeSingle();
  const info=(scanner?.info??{}) as Record<string,any>;
  const refreshKeyboard = { inline_keyboard: [[{ text: "↻ Refresh", callback_data: `refresh:${symbol}` }]] };
  const lines: string[] = [isBtc ? "🪙 <b>BTCUSD · TREND PULLBACK</b>" : "🥇 <b>XAUUSD · TREND PULLBACK</b>"];
  // Machine 1 streams: XAUUSD SCALP (M30, 2R) + NORMAL (H1, 3R); BTCUSD NORMAL (H1, 4R).
  const streams = (info.streams ?? {}) as Record<string, Record<string, any>>;
  const label = (status: string) => status === "signal" ? "🔔 SIGNAL" : status === "no_setup" || status === "idle" ? "⏳ waiting for a valid setup" : status === "market_closed" ? "⏸ market closed" : status === "switched_off" || status === "off" ? "⏸ OFF" : status === "error" ? "⚠️ error" : status === "news_unavailable" ? "⚠️ news calendar unavailable" : status === "waiting_candle" ? "⏳ waiting for the next candle" : esc(status);
  const entries = Object.entries(streams);
  if (!entries.length) lines.push("", "No scan yet.");
  for (const [key, st] of entries) {
    const kind = key.split(":")[1] ?? key;
    lines.push("", `<b>${kind === "SCALP" ? "⚡ SCALP · M30 · 2R" : isBtc ? "☀️ NORMAL · H1 · 4R" : "☀️ NORMAL · H1 · 3R"}</b>`, label(String(st.status ?? "")));
    if (st.last_bar) lines.push(`Last candle: ${new Date(String(st.last_bar)).toISOString().slice(0, 16).replace("T", " ")} UTC`);
    const checks = st.checks && typeof st.checks === "object" ? Object.entries(st.checks as Record<string, number>).filter(([k]) => !["setups", "signals"].includes(k)) : [];
    if (checks.length) lines.push("Rejected in the scanned window: " + checks.map(([k, v]) => `${esc(k)} ${v}`).join(", "));
  }
  const { data: openSignals } = await db.from("trading_signals").select("direction,entry,sl,tp1,created_at,status").eq("symbol", symbol).is("closed_at", null).in("status", ["active", "tp1", "tp2"]).order("created_at");
  for (const sig of openSignals ?? []) lines.push("", `🟢 <b>OPEN ${String(sig.direction).toUpperCase()}</b> · Entry ${Number(sig.entry).toFixed(2)} · SL ${Number(sig.sl).toFixed(2)} · TP ${Number(sig.tp1).toFixed(2)}`);
  if (!openSignals?.length) lines.push("", "No open trade.");
  if (isBtc) lines.push("", "<i>BiQuote prices · subscription-gated · no execution.</i>");
  const reportText=lines.join("\n");
  if(messageId===undefined){await send(chat,reportText,refreshKeyboard);return;}
  const edited=await tg("editMessageText",{chat_id:chat,message_id:messageId,text:reportText,parse_mode:"HTML",disable_web_page_preview:true,reply_markup:refreshKeyboard});
  if(!edited.ok && !String(edited.description??"").toLowerCase().includes("message is not modified")) console.error("machine report refresh edit failed",edited.description??"unknown");
}


// ---- Admin setup check: /mashin1 /mashin2 /mashin3 --------------------------------------------------------------------
// Each machine's newest scan, step by step: ✅ met, ⏳ still missing, and what the machine waits for. The steps come from
// the scanners' heartbeats (engine/progress.ts, written at every scanned candle); nothing is computed or sent from here.
type ProgressStep = { ok: boolean; text: string };
type Progress = {
  at: string; tf: string; side: "BUY" | "SELL" | null; price: number; done: number; total: number; steps: ProgressStep[]; wait: string;
  trade?: { entry: number; sl: number; tp: number }; marks?: ChartMarks;
};

const CHECKS: Record<1 | 2, { title: string; machine: string; streams: { worker: string; key: string; label: string }[] }> = {
  1: {
    title: "🥇 <b>AURUM TREND · Setup check</b>", machine: "trend",
    streams: [
      { worker: "signal_scanner", key: "XAUUSD:SCALP", label: "⚡ SCALP · XAUUSD M30 · 2R" },
      { worker: "signal_scanner", key: "XAUUSD:NORMAL", label: "☀️ DAY · XAUUSD H1 · 3R" },
      { worker: "crypto_signal_scanner", key: "BTCUSD:NORMAL", label: "🪙 DAY · BTCUSD H1 · 4R" },
    ],
  },
  2: {
    title: "🎯 <b>LIQUIDITY HUNTER · Setup check</b> <i>(admin kaliya)</i>", machine: "structure",
    streams: [{ worker: "structure_scanner", key: "XAUUSD:SCALP", label: "⚡ SCALP · XAUUSD M5 · 2R" }],
  },
};

const STATUS_LINE: Record<string, string> = {
  off: "⏸ OFF (Admin)", switched_off: "⏸ OFF (Admin)", market_closed: "⏸ Suuqa waa xiran yahay", news_unavailable: "⚠️ Kalandarka wararka lama hayo",
  error: "⚠️ Cillad scanner", insufficient_history: "⚠️ Xog ku filan ma jirto", data_mismatch: "⚠️ Xogta candle-ka ma waafaqsana",
};

/** The linked admin's service client, or null after telling the person why not. */
async function adminDb(chat: number, telegramUserId: number) {
  if (!SERVICE_ROLE_KEY) { await send(chat, "⚠️ Adeeggan hadda ma shaqeynayo."); return null; }
  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: link } = await db.from("telegram_links").select("user_id").eq("telegram_user_id", telegramUserId).eq("chat_id", chat).maybeSingle();
  if (!link) { await send(chat, "⛔ Admin Telegram link lama xaqiijin. Amarkan Admin oo keliya ayaa isticmaali kara."); return null; }
  const { data: profile } = await db.from("profiles").select("role").eq("id", link.user_id).maybeSingle();
  if (!profile || !["admin", "super_admin"].includes(String(profile.role))) { await send(chat, "⛔ Amarkan waxaa heli kara Admin iyo Super Admin oo keliya."); return null; }
  return db;
}

/** London-local 08:00 of the London day that contains `at` (UTC ms). */
function londonEight(at: number) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
  const [y, m, d] = day.split("-").map(Number);
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/London", timeZoneName: "shortOffset" }).formatToParts(new Date(at)).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const offset = zone === "GMT" ? 0 : Number(zone.replace("GMT", "")) || 0;
  return Date.UTC(y, m - 1, d, 8 - offset, 0);
}

type ServiceDb = NonNullable<Awaited<ReturnType<typeof adminDb>>>;

async function newsCheck(db: ServiceDb, now: number) {
  const [{ data: monitor }, { data: calendar }, { data: machine }, { data: rows }] = await Promise.all([
    db.from("worker_heartbeats").select("status,last_seen,info").eq("worker", "news_monitor").maybeSingle(),
    db.from("worker_heartbeats").select("status,info").eq("worker", "news_calendar").maybeSingle(),
    db.from("machines").select("switches").eq("key", "news").maybeSingle(),
    db.from("news_events").select("name,scheduled_at").eq("country", "USD").in("impact", ["high", "medium"])
      .gte("scheduled_at", new Date(now - 60 * 60_000).toISOString()).lte("scheduled_at", new Date(now + 21 * 86_400_000).toISOString()).order("scheduled_at").limit(400),
  ]);
  const seen = new Set<string>();
  const events = ((rows ?? []) as { name: string; scheduled_at: string }[]).filter((e) => tierOf(e.name) <= 2).filter((e) => {
    const key = e.scheduled_at + "|" + (/minutes/i.test(e.name) ? "minutes" : e.name.toLowerCase());
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((e) => ({ name: e.name, at: Date.parse(e.scheduled_at), tier: tierOf(e.name) }));
  const sw = (machine?.switches ?? {}) as Record<string, boolean>;
  const info = (monitor?.info ?? {}) as Record<string, unknown>;
  const lines = ["📰 <b>NEWS RADAR · Check</b>", `🕒 ${twoZonesText(now)}`, ""];
  const running = sw.master === true && sw.monitoring !== false;
  lines.push(`${running && monitor?.status === "ok" ? "✅" : "⏳"} Monitor: ${esc(String(monitor?.status ?? "—"))}${monitor?.last_seen ? ` · ${twoZonesText(String(monitor.last_seen))}` : ""}`);
  lines.push(`${calendar?.status === "ok" ? "✅" : "⏳"} Kalandarka: ${esc(String((calendar?.info as Record<string, unknown> | null)?.calendar_completeness ?? calendar?.status ?? "—"))}`);
  const today = events.filter((e) => e.at >= now - 60 * 60_000 && e.at <= now + 24 * 3_600_000);
  lines.push("", "<b>24-ka saac ee soo socda (USD muhiim):</b>");
  if (!today.length) lines.push("— Ma jiro");
  for (const e of today) lines.push(`${e.at <= now ? "✅" : "⏳"} ${twoZonesText(e.at)} — ${esc(e.name)}${e.tier === 1 ? " ⚠️" : ""}`);
  // Next London-open warning: the first London weekday whose 08:00-24:00 window has an important release.
  let warn: { at: number; list: typeof events } | null = null;
  for (const e of events) {
    const eight = londonEight(e.at);
    const weekday = new Date(eight).getUTCDay();
    if (eight + 10 * 60_000 <= now || weekday === 0 || weekday === 6 || e.at < eight || e.at > eight + 16 * 3_600_000) continue;
    warn = { at: eight, list: events.filter((x) => x.at >= eight && x.at <= eight + 16 * 3_600_000) };
    break;
  }
  const sentToday = typeof info.london_day === "string" && info.london_day !== "" &&
    info.london_day === new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
  lines.push("");
  if (sentToday && londonEight(now) <= now) lines.push("✅ Digniinta London-ka maanta waa la hubiyay");
  lines.push(warn
    ? `⏳ Digniinta London-ka xigta: ${twoZonesText(warn.at)} — ${warn.list.slice(0, 4).map((e) => esc(e.name)).join(", ")}`
    : "⏳ Digniinta London-ka xigta: 3-da toddobaad ee soo socda wax war muhiim ah ma jiraan");
  const tier1 = events.find((e) => tenMinute(e.name) && e.at - 9 * 60_000 > now);
  lines.push(tier1
    ? `⏳ Fariinta 10 daqiiqo ee xigta: ${twoZonesText(tier1.at - 10 * 60_000)} — ${esc(tier1.name)} (wararku: ${twoZonesText(tier1.at)})`
    : "⏳ Fariinta 10 daqiiqo: 3-da toddobaad ee soo socda NFP/CPI/FOMC ma jiraan");
  lines.push("", `Research trade T−10: ${sw.customer_trades === true ? "macaamiisha" : "admin kaliya"} · Macaamiisha: ${sw.customer === true ? "ON" : "OFF"}`);
  return lines.join("\n");
}

/** One picture per stream of the check: the candles, what the setup has found and the levels it still waits for. */
async function checkCharts(db: ServiceDb, chat: number, n: 1 | 2) {
  const spec = CHECKS[n];
  const workers = [...new Set(spec.streams.map((s) => s.worker))];
  const { data: beats } = await db.from("worker_heartbeats").select("worker,info").in("worker", workers);
  let sent = 0;
  for (const s of spec.streams) {
    const beat = (beats ?? []).find((b: { worker: string }) => b.worker === s.worker) as { info: Record<string, unknown> } | undefined;
    const stream = ((((beat?.info ?? {}) as Record<string, unknown>).streams ?? {}) as Record<string, Record<string, unknown>>)[s.key] ?? {};
    const progress = stream.progress as Progress | undefined;
    if (!progress?.marks || ["off", "switched_off"].includes(String(stream.status ?? ""))) continue;
    try {
      const symbol = s.key.split(":")[0];
      let query = db.from("market_candles").select("t,o,h,l,c").eq("symbol", symbol).eq("tf", progress.tf).lt("t", progress.at);
      if (symbol === "BTCUSD") query = query.eq("source", "biquote");
      const { data: rows } = await query.order("t", { ascending: false }).limit(70);
      const candles = ((rows ?? []) as { t: string; o: number; h: number; l: number; c: number }[]).reverse()
        .map((k) => ({ t: Date.parse(k.t), o: Number(k.o), h: Number(k.h), l: Number(k.l), c: Number(k.c) }));
      if (candles.length < 20) continue;
      const lines: ChartLine[] = progress.trade
        ? [{ label: "ENTRY", price: progress.trade.entry, color: COLORS.entry }, { label: "SL", price: progress.trade.sl, color: COLORS.sl }, { label: "TP1", price: progress.trade.tp, color: COLORS.tp, dashed: true }]
        : [{ label: "NOW", price: Number(progress.price), color: [148, 163, 184], dashed: true }];
      const name = n === 1 ? "AURUM TREND" : "LIQUIDITY HUNTER";
      const png = await chartPng({
        title: `${symbol} · ${name} · ${progress.tf} · ${progress.done}/${progress.total}`,
        subtitle: `SETUP CHECK · ${twoZonesText(progress.at)}`, candles, lines, entryAt: Date.parse(progress.at),
        footer: [twoZonesText(candles[0].t).split(" · ")[0], twoZonesText(candles.at(-1)!.t).split(" · ")[0]], marks: progress.marks,
      });
      const side = progress.side ? ` · ${progress.side === "BUY" ? "🟢 BUY" : "🔴 SELL"}` : "";
      const photo = await sendPhoto(chat, png, `<b>${s.label}</b>${side} · <b>${progress.done}/${progress.total}</b>\n➡️ ${esc(progress.wait)}`.slice(0, 1000));
      if (photo.ok) sent++;
      else console.error("check chart", photo.description);
    } catch (error) {
      console.error("check chart", (error as Error).message);
    }
  }
  if (!sent) await send(chat, "📈 Chart weli lama hayo: check-ga koowaad wuxuu imanayaa marka candle-ka xiga xirmo.");
}

/** NEWS RADAR chart: the next important release and its T-10 signal time on the candles, and the NEWS-2 position as it
 *  would be prepared if T-10 were now (direction = the 4-hour drift when it is at least 0.5 ATR, stop 1 ATR, target 2R). */
async function newsChart(db: ServiceDb, chat: number, now: number) {
  const { data: rows } = await db.from("news_events").select("name,scheduled_at").eq("country", "USD").in("impact", ["high", "medium"])
    .gt("scheduled_at", new Date(now).toISOString()).lte("scheduled_at", new Date(now + 14 * 86_400_000).toISOString()).order("scheduled_at").limit(200);
  const seen = new Set<string>();
  const events = ((rows ?? []) as { name: string; scheduled_at: string }[]).filter((e) => tierOf(e.name) <= 2).filter((e) => {
    const key = e.scheduled_at + "|" + (/minutes/i.test(e.name) ? "minutes" : e.name.toLowerCase());
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((e) => ({ name: e.name, at: Date.parse(e.scheduled_at), t10: tenMinute(e.name) }));
  const next = events.find((e) => e.t10) ?? events[0];
  if (!next) { await send(chat, "📈 2-da toddobaad ee soo socda war muhiim ah (USD) ma jiro."); return; }
  // Candles so that the release falls in the chart's free right part (about 17 candles ahead).
  const ahead = (next.at - now) / 3_600_000;
  const tf = ahead <= 4 ? "M15" : ahead <= 16 ? "H1" : "H4";
  const [{ data: rows70 }, { data: h1 }, { data: last }] = await Promise.all([
    db.from("market_candles").select("t,o,h,l,c").eq("symbol", "XAUUSD").eq("tf", tf).lt("t", new Date(now).toISOString()).order("t", { ascending: false }).limit(70),
    db.from("market_candles").select("t,h,l,c").eq("symbol", "XAUUSD").eq("tf", "H1").lt("t", new Date(now - 3_600_000).toISOString()).order("t", { ascending: false }).limit(15),
    db.from("market_candles").select("t,c").eq("symbol", "XAUUSD").eq("tf", "M1").order("t", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const candles = ((rows70 ?? []) as { t: string; o: number; h: number; l: number; c: number }[]).reverse()
    .map((k) => ({ t: Date.parse(k.t), o: Number(k.o), h: Number(k.h), l: Number(k.l), c: Number(k.c) }));
  const hours = ((h1 ?? []) as { t: string; h: number; l: number; c: number }[]).reverse();
  const price = last ? Number(last.c) : candles.at(-1)?.c ?? NaN;
  if (candles.length < 20 || hours.length < 15 || !Number.isFinite(price)) { await send(chat, "📈 Chart-ka wararka: xog ku filan hadda ma jirto."); return; }
  const tr = hours.slice(1).map((b, i) => Math.max(b.h - b.l, Math.abs(b.h - hours[i].c), Math.abs(b.l - hours[i].c)));
  const atr = tr.reduce((a, b) => a + b, 0) / tr.length;
  const four = hours[hours.length - 4]?.c ?? NaN;
  const drift = price - four;
  const side = Number.isFinite(drift) && Math.abs(drift) >= 0.5 * atr ? (drift > 0 ? "BUY" : "SELL") : null;
  const d = side === "BUY" ? 1 : -1;
  const name = next.name.toUpperCase().replace(/[^A-Z0-9 ./&%-]/g, "").slice(0, 20);
  const so = (t: number) => twoZonesText(t).split(" · ")[0].replace(" SO", "");
  const marks: ChartMarks = {
    side, style: "tv", note: "", zones: [], levels: [], points: [], series: [],
    events: [
      ...(next.t10 ? [{ t: next.at - 10 * 60_000, label: "T-10", kind: "signal" as const }] : []),
      { t: next.at, label: name, kind: "news" as const },
    ],
    plan: side && next.t10 ? { from: next.at - 10 * 60_000, to: next.at + 2 * 3_600_000, entry: price, sl: price - d * atr, tp: price + d * 2 * atr, side, label: `${side} PREVIEW` } : undefined,
    checklist: [
      { label: `${name.slice(0, 14)} ${so(next.at)}`, ok: true },
      { label: next.t10 ? `T-10 ${so(next.at - 10 * 60_000)}` : "NO T-10 (TIER 2)", ok: false },
      { label: `DRIFT ${drift >= 0 ? "+" : ""}${drift.toFixed(1)} / ${(0.5 * atr).toFixed(1)}`, ok: Boolean(side) },
      { label: side ? `${side} 2R` : "NO SIDE YET", ok: Boolean(side) },
    ],
  };
  const png = await chartPng({
    title: `XAUUSD · NEWS RADAR · ${tf}`, subtitle: `NEXT ${name} · ${twoZonesText(next.at)}`, candles,
    lines: [{ label: "NOW", price, color: [148, 163, 184] }], marks,
  });
  const caption = [
    `<b>📰 ${esc(next.name)}</b> · ${twoZonesText(next.at)}`,
    next.t10 ? `⏰ Signal T−10: ${twoZonesText(next.at - 10 * 60_000)} (fariinta macaamiisha + trade-ka NEWS-2 ee admin-ka)` : "Kan fariin 10-daqiiqo ah ma leh (tier 2): digniinta London kaliya.",
    side
      ? `PREVIEW hadda: ${side} ${price.toFixed(2)} · SL ${(price - d * atr).toFixed(2)} · TP ${(price + d * 2 * atr).toFixed(2)} (4-tii saac ${drift >= 0 ? "+" : ""}${drift.toFixed(2)} ≥ 0.5 ATR ${(0.5 * atr).toFixed(2)}). Jihada dhabta ah waxaa go'aamiya T−10.`
      : `PREVIEW hadda: jiho ma jirto (4-tii saac ${drift >= 0 ? "+" : ""}${drift.toFixed(2)} < 0.5 ATR ${(0.5 * atr).toFixed(2)}): T−10 haddii ay sidan tahay trade lama diro.`,
    "NEWS-2 backtest 2017–2026: −29.7R (ma ansixin): kaliya xog ahaan.",
  ].join("\n");
  const photo = await sendPhoto(chat, png, caption.slice(0, 1000));
  if (!photo.ok) console.error("news chart", photo.description);
}

async function setupCheck(chat: number, telegramUserId: number, n: 1 | 2 | 3, messageId?: number) {
  const db = await adminDb(chat, telegramUserId);
  if (!db) return;
  const now = Date.now();
  const keyboard = { inline_keyboard: [[{ text: "↻ Cusboonaysii", callback_data: `chk:${n}` }, { text: "📈 Chart", callback_data: `chc:${n}` }]] };
  let body: string;
  if (n === 3) {
    body = await newsCheck(db, now);
  } else {
    const spec = CHECKS[n];
    const workers = [...new Set(spec.streams.map((s) => s.worker))];
    const [{ data: beats }, { data: price }, { data: open }] = await Promise.all([
      db.from("worker_heartbeats").select("worker,status,last_seen,info").in("worker", workers),
      db.from("market_candles").select("t,c").eq("symbol", "XAUUSD").eq("tf", "M1").order("t", { ascending: false }).limit(1).maybeSingle(),
      db.from("trading_signals").select("symbol,direction,entry,sl,tp1,created_at").eq("machine_key", spec.machine).is("closed_at", null).in("status", ["active", "tp1", "tp2"]).order("created_at"),
    ]);
    const lines = [spec.title, `🕒 ${twoZonesText(now)}${price ? ` · XAUUSD ${Number(price.c).toFixed(2)}` : ""}`];
    for (const s of spec.streams) {
      const beat = (beats ?? []).find((b: { worker: string }) => b.worker === s.worker) as { status: string; last_seen: string; info: Record<string, unknown> } | undefined;
      const st = (((beat?.info ?? {}) as Record<string, unknown>).streams ?? {}) as Record<string, Record<string, unknown>>;
      const stream = st[s.key] ?? {};
      const status = String(stream.status ?? "");
      const progress = stream.progress as Progress | undefined;
      const off = ["off", "switched_off"].includes(status);
      lines.push("");
      if (off) { lines.push(`<b>${s.label}</b>`, STATUS_LINE[status]); continue; }
      if (!progress) {
        lines.push(`<b>${s.label}</b>`, STATUS_LINE[status] ?? "⏳ Check-ga koowaad wuxuu imanayaa marka candle-ka xiga xirmo.");
        continue;
      }
      const side = progress.side ? ` · ${progress.side === "BUY" ? "🟢 BUY" : "🔴 SELL"}` : "";
      lines.push(`<b>${s.label}</b>${side} · <b>${progress.done}/${progress.total}</b>`);
      if (STATUS_LINE[status]) lines.push(STATUS_LINE[status]);
      if (status === "signal") lines.push("🔔 Signal waa la diray");
      for (const step of progress.steps) lines.push(`${step.ok ? "✅" : "⏳"} ${esc(step.text)}`);
      lines.push(`➡️ <i>${esc(progress.wait)}</i>`);
      lines.push(`<i>Candle-kii la hubiyay: ${twoZonesText(progress.at)}</i>`);
    }
    for (const sig of open ?? []) lines.push("", `🟢 <b>OPEN ${String(sig.direction).toUpperCase()} ${esc(String(sig.symbol))}</b> · Entry ${Number(sig.entry).toFixed(2)} · SL ${Number(sig.sl).toFixed(2)} · TP ${Number(sig.tp1).toFixed(2)}`);
    if (!(open ?? []).length) lines.push("", "Trade furan ma jiro.");
    body = lines.join("\n");
  }
  if (messageId === undefined) {
    await send(chat, body, keyboard);
    // The command also sends the charts of the check (the 📈 Chart button sends them again later).
    if (n === 3) await newsChart(db, chat, now);
    else await checkCharts(db, chat, n);
    return;
  }
  const edited = await tg("editMessageText", { chat_id: chat, message_id: messageId, text: body, parse_mode: "HTML", disable_web_page_preview: true, reply_markup: keyboard });
  if (!edited.ok && !String(edited.description ?? "").toLowerCase().includes("message is not modified")) console.error("setup check edit failed", edited.description ?? "unknown");
}

type BacktestSymbol = "XAUUSD" | "BTCUSD";
async function backtestAdmin(chat:number,tgId:number){
  if(!SERVICE_ROLE_KEY){await send(chat,"⚠️ Backtest service unavailable.");return null;}
  const db=createClient(SUPABASE_URL,SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:link}=await db.from("telegram_links").select("user_id").eq("telegram_user_id",tgId).eq("chat_id",chat).maybeSingle();
  if(!link){await send(chat,"⛔ Admin Telegram link lama xaqiijin. Marka hore ku xir Telegram-ka akoonka Admin-ka.");return null;}
  const {data:profile}=await db.from("profiles").select("role").eq("id",link.user_id).maybeSingle();
  if(!profile||!["admin","super_admin"].includes(String(profile.role))){await send(chat,"⛔ Admin iyo Super Admin oo keliya ayaa backtest samayn kara.");return null;}
  return {db,userId:link.user_id};
}
async function startAdminBacktest(chat:number,tgId:number){
  const auth=await backtestAdmin(chat,tgId);if(!auth)return;
  if(TOKEN&&SECRET)await tg("setWebhook",{url:PUBLIC_URL,secret_token:SECRET,allowed_updates:["message","callback_query"],drop_pending_updates:false});
  await tg("setMyCommands",{commands:COMMANDS});
  await send(chat,"🧪 <b>ADMIN · BACKTEST CONTROL</b>\nChoose market:",{inline_keyboard:[[{text:"🥇 XAUUSD",callback_data:"bt:market:XAUUSD"},{text:"🪙 BTCUSD",callback_data:"bt:market:BTCUSD"}]]});
}
async function backtestCalendar(chat:number,mode:"from"|"to",symbol:BacktestSymbol,strategy:string,month:string,from?:string){
  const [y,m]=month.split("-").map(Number),firstDow=new Date(Date.UTC(y,m-1,1)).getUTCDay(),days=new Date(Date.UTC(y,m,0)).getUTCDate();
  const nav=mode==="from"?"bt:calf:"+symbol+":"+strategy+":":"bt:calt:"+symbol+":"+strategy+":"+from+":";
  const pick=(d:string)=>mode==="from"?"bt:pickf:"+symbol+":"+strategy+":"+d:"bt:pikt:"+symbol+":"+strategy+":"+from+":"+d;
  const rows:{text:string;callback_data:string}[][]=[
    [{text:"‹",callback_data:nav+new Date(Date.UTC(y,m-2,1)).toISOString().slice(0,7)},{text:month+" UTC",callback_data:"bt:noop"},{text:"›",callback_data:nav+new Date(Date.UTC(y,m,1)).toISOString().slice(0,7)}],
    ["Su","Mo","Tu","We","Th","Fr","Sa"].map(text=>({text,callback_data:"bt:noop"})),
  ];
  let week:{text:string;callback_data:string}[]=[];
  for(let i=0;i<firstDow;i++)week.push({text:" ",callback_data:"bt:noop"});
  for(let d=1;d<=days;d++){const date=y+"-"+String(m).padStart(2,"0")+"-"+String(d).padStart(2,"0");week.push({text:String(d),callback_data:pick(date)});if(week.length===7){rows.push(week);week=[];}}
  if(week.length){while(week.length<7)week.push({text:" ",callback_data:"bt:noop"});rows.push(week);}
  rows.push([{text:"Cancel",callback_data:"bt:cancel"}]);
  await send(chat,mode==="from"?"🗓 <b>"+symbol+" BACKTEST</b>\nSelect FROM date (UTC).":"🗓 <b>"+symbol+" BACKTEST</b>\nFROM: <b>"+from+"</b>\nSelect TO date (UTC).",{inline_keyboard:rows});
}
async function backtestConfirm(chat:number,symbol:BacktestSymbol,strategy:string,from:string,to:string){
  const label=strategy==="trend_pullback"?"Trend Pullback (TP-1)":strategy;
  await send(chat,["🧪 <b>BACKTEST CONFIRMATION</b>","Market: <b>"+symbol+"</b>","From: <b>"+from+"</b> UTC","To: <b>"+to+"</b> UTC (inclusive)","Strategy: <b>"+esc(label)+"</b>",symbol==="BTCUSD"?"Data: BiQuote BTCUSD · NORMAL H1 (4R)":"Data: XAUUSD historical feed · SCALP M30 (2R) + NORMAL H1 (3R)","","Press START to queue."].join("\n"),{inline_keyboard:[[{text:"▶ START BACKTEST",callback_data:"bt:run:"+symbol+":"+strategy+":"+from+":"+to}],[{text:"Cancel",callback_data:"bt:cancel"}]]});
}
async function sendBacktestResult(chat:number,// deno-lint-ignore no-explicit-any
db:any,id:string,messageId?:number){
  const updateMessage=async(body:string,markup?:Record<string,unknown>)=>{
    if(messageId===undefined){await send(chat,body,markup);return;}
    const result=await tg("editMessageText",{chat_id:chat,message_id:messageId,text:body,parse_mode:"HTML",disable_web_page_preview:true,...(markup?{reply_markup:markup}:{})});
    if(!result.ok)console.error("backtest editMessageText failed",result.description??"unknown");
  };
  const {data:job}=await db.from("backtest_jobs").select("id,symbol,date_from,date_to,status,progress,error,strategy_keys,timeframes").eq("id",id).maybeSingle();
  if(!job){await updateMessage("⚠️ Backtest job lama helin.");return;}
  if(job.status!=="done"&&job.status!=="failed"){await updateMessage("🧪 <b>"+job.symbol+" · BACKTEST</b>\nPeriod: "+job.date_from+" → "+job.date_to+"\nStatus: <b>"+esc(job.status)+"</b>\nProgress: <b>"+Number(job.progress??0).toFixed(0)+"%</b>\nWeli wuu socdaa.",{inline_keyboard:[[{text:"↻ Refresh Results",callback_data:"bt:res:"+job.id}]]});return;}
  if(job.status==="failed"){await updateMessage("❌ <b>"+job.symbol+" · BACKTEST FAILED</b>\n"+job.date_from+" → "+job.date_to+"\n"+esc(String(job.error??"Backtest failed.")));return;}
  const {data:row}=await db.from("backtest_results").select("metrics").eq("job_id",id).maybeSingle();
  if(!row?.metrics){await updateMessage("⚠️ Backtest waa dhammaaday, laakiin metrics lama helin.");return;}
  const metrics=row.metrics as Record<string,any>,s=(metrics.summary??metrics) as Record<string,any>;
  const n=(v:unknown,d=2)=>Number.isFinite(Number(v))?Number(v).toFixed(d):"—",total=Number(s.total_r??metrics.total_r??0);
  const lines=["📊 <b>"+job.symbol+" · BACKTEST RESULTS</b>","Period: "+job.date_from+" → "+job.date_to,"Strategy: "+esc((job.strategy_keys??[]).join(", ")),"Timeframes: "+esc((job.timeframes??[]).join(", ")),"","<b>Total trades:</b> "+n(s.trades??metrics.trades,0),"<b>Wins / Losses:</b> "+n(s.wins,0)+" / "+n(s.losses,0),"<b>Win rate:</b> "+n(s.win_rate??metrics.win_rate,1)+"%","<b>Net result:</b> "+(total>=0?"+":"")+n(total)+"R","<b>Profit factor:</b> "+n(s.profit_factor??metrics.profit_factor),"<b>Max drawdown:</b> "+n(s.max_drawdown_r??metrics.max_drawdown_r)+"R","<b>Expectancy:</b> "+n(s.expectancy_r??metrics.expectancy_r)+"R"];
  const streams=metrics.streams&&typeof metrics.streams==="object"?Object.entries(metrics.streams as Record<string,any>):[];
  if(streams.length>1){lines.push("","<b>By strategy:</b>");for(const [name,v] of streams.slice(0,8))lines.push("• "+esc(name)+": "+n(v.trades,0)+" trades · "+n(v.win_rate,1)+"% · "+(Number(v.total_r??0)>=0?"+":"")+n(v.total_r)+"R");}
  lines.push("","Natiijooyinka R ayay ku salaysan yihiin. Past performance ma dammaanad qaado mustaqbalka.");await updateMessage(lines.join("\n"));
}
async function handleBacktestCallback(chat:number,tgId:number,data:string){
  const auth=await backtestAdmin(chat,tgId);if(!auth)return;const db=auth.db,userId=auth.userId,p=data.split(":");
  if(data==="bt:cancel"){await send(chat,"Backtest setup waa la joojiyey.");return;}if(data==="bt:noop")return;
  if(p[1]==="market"&&p.length===3){
    const symbol=p[2] as BacktestSymbol;if(symbol!=="XAUUSD"&&symbol!=="BTCUSD")return;
    // Machine 1 has one strategy: no choice to make.
    await backtestCalendar(chat,"from",symbol,"trend_pullback",new Date().toISOString().slice(0,7));return;
  }
  if(p[1]==="strategy"&&p.length===4){const symbol=p[2] as BacktestSymbol,strategy=p[3];if(strategy!=="trend_pullback")return;await backtestCalendar(chat,"from",symbol,strategy,new Date().toISOString().slice(0,7));return;}
  if(p[1]==="calf"&&p.length===5){await backtestCalendar(chat,"from",p[2] as BacktestSymbol,p[3],p[4]);return;}
  if(p[1]==="calt"&&p.length===6){await backtestCalendar(chat,"to",p[2] as BacktestSymbol,p[3],p[5],p[4]);return;}
  if(p[1]==="pickf"&&p.length===5){const from=p[4];if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||from>new Date().toISOString().slice(0,10)){await send(chat,"FROM date ma saxna ama waa mustaqbal.");return;}await backtestCalendar(chat,"to",p[2] as BacktestSymbol,p[3],from.slice(0,7),from);return;}
  if(p[1]==="pikt"&&p.length===6){const from=p[4],to=p[5];if(!/^\d{4}-\d{2}-\d{2}$/.test(to)||to<from||to>new Date().toISOString().slice(0,10)){await send(chat,"TO waa inuu ka dambeeyaa FROM, mana noqon karo mustaqbal.");return;}await backtestConfirm(chat,p[2] as BacktestSymbol,p[3],from,to);return;}
  if(p[1]==="run"&&p.length===6){
    const symbol=p[2] as BacktestSymbol,strategy=p[3],from=p[4],to=p[5];
    if((symbol!=="XAUUSD"&&symbol!=="BTCUSD")||!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to||to>new Date().toISOString().slice(0,10)){await send(chat,"⛔ Market ama dates sax ma aha.");return;}
    const {count:active,error:activeError}=await db.from("backtest_jobs").select("id",{count:"exact",head:true}).in("status",["queued","running","paused"]);
    if(activeError){await send(chat,"⚠️ Queue lama hubin karin.");return;}if((active??0)>=10){await send(chat,"⏳ Backtest queue waa buuxaa. Sug mid kale inuu dhammaado.");return;}
    if(strategy!=="trend_pullback"){await send(chat,"⛔ Mashiinku wuxuu tijaabiyaa Trend Pullback oo keliya.");return;}
    const keys=["trend_pullback"];
    let sourceId:string|null=null;if(symbol==="XAUUSD"){const {data:source}=await db.from("market_data_sources").select("id").eq("kind","historical").eq("enabled",true).order("priority").limit(1).maybeSingle();sourceId=source?.id??null;}
    const {data:job,error}=await db.from("backtest_jobs").insert({name:"Telegram admin · "+symbol+" · "+keys.join("+")+" · "+from+" to "+to,symbol,strategy_keys:keys,timeframes:symbol==="BTCUSD"?["H1"]:["M30","H1"],date_from:from,date_to:to,params:{},data_source_id:sourceId,status:"queued",progress:0,created_by:userId}).select("id").single();
    if(error||!job){await send(chat,"⚠️ Backtest lama la gelin: "+esc(error?.message??"database error"));return;}
    await send(chat,"✅ <b>BACKTEST QUEUED</b>\nMarket: <b>"+symbol+"</b>\nPeriod: "+from+" → "+to+"\nStrategies: "+esc(keys.join(", "))+"\nJob: <code>"+job.id+"</code>\nBacktester-ka ayaa qaadan doona marka uu helo slot.",{inline_keyboard:[[{text:"↻ View Progress / Results",callback_data:"bt:res:"+job.id}]]});return;
  }
  if(p[1]==="res"&&p.length===3&&/^[0-9a-f-]{36}$/i.test(p[2]))await sendBacktestResult(chat,db,p[2]);
}

async function handleTelegram(request: Request) {
  if (!SECRET || !sameText(request.headers.get("x-telegram-bot-api-secret-token") ?? "", SECRET)) return json({ ok: false }, 401);
  const update = (await request.json().catch(() => null)) as Update | null;
  const callback = update?.callback_query;
  if (callback) {
    if (!callback.from || callback.from.is_bot || !callback.message?.chat || callback.message.chat.type !== "private") return json({ ok: true });
    const data = callback.data ?? "";
    if (data.startsWith("bt:")) { await tg("answerCallbackQuery", { callback_query_id: callback.id, text: data.startsWith("bt:res:") ? "Refreshing this message…" : "Backtest menu updated." }); if (data.startsWith("bt:res:")) { const auth=await backtestAdmin(callback.message.chat.id,callback.from.id); if(auth) await sendBacktestResult(callback.message.chat.id,auth.db,data.split(":")[2],callback.message.message_id); } else await handleBacktestCallback(callback.message.chat.id, callback.from.id, data); return json({ ok: true }); }
    const decision = /^rv:([yn]):([0-9a-f-]{36})$/i.exec(data);
    if (decision) {
      await decideReview(callback.message.chat.id, callback.from.id, callback.message.message_id, callback.id, decision[1] === "y", decision[2]);
      return json({ ok: true });
    }
    const chart = /^chc:([123])$/.exec(data);
    if (chart) {
      await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Chart-ka ayaa la diyaarinayaa…" });
      const db = await adminDb(callback.message.chat.id, callback.from.id);
      if (db && chart[1] === "3") await newsChart(db, callback.message.chat.id, Date.now());
      else if (db) await checkCharts(db, callback.message.chat.id, Number(chart[1]) as 1 | 2);
      return json({ ok: true });
    }
    const check = /^chk:([123])$/.exec(data);
    if (check) {
      await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Waa la cusboonaysiinayaa…" });
      await setupCheck(callback.message.chat.id, callback.from.id, Number(check[1]) as 1 | 2 | 3, callback.message.message_id);
      return json({ ok: true });
    }
    const match = /^(?:refresh):(BTCUSD|XAUUSD)$/.exec(data);
    if (!match) { await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Action is not available." }); return json({ ok: true }); }
    await tg("answerCallbackQuery", { callback_query_id: callback.id, text: "Updating setup progress…" });
    await adminMachineReport(callback.message.chat.id, callback.from.id, match[1] as "BTCUSD" | "XAUUSD", callback.message.message_id);
    return json({ ok: true });
  }
  const message = update?.message;
  if (!message?.from || message.from.is_bot || !message.chat || message.chat.type !== "private") return json({ ok: true });
  const l = lang(message.from.language_code);
  const chat = message.chat.id;
  const words = (message.text ?? "").trim();
  if (words.startsWith("/")) await tg("setMyCommands", { commands: COMMANDS });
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
  } else if (/^\/backtest(?:@\w+)?$/i.test(words)) {
    await startAdminBacktest(chat, message.from.id);
  } else if (/^\/(?:mashin|machine|mashiin)\s*([123])(?:@\w+)?$/i.test(words)) {
    await setupCheck(chat, message.from.id, Number(/([123])/.exec(words)![1]) as 1 | 2 | 3);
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
    const hook = await tg("setWebhook", { url: PUBLIC_URL, secret_token: SECRET, allowed_updates: ["message", "callback_query"], drop_pending_updates: false });
    if (!hook.ok) return json({ ok: false, code: "telegram", detail: hook.description ?? null });
    await tg("setMyCommands", { commands: COMMANDS });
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
async function handleMachine(request: Request): Promise<Response> {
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
  if (body.action === "retry_failed") {
    if (!(controls.master && controls.auto && controls.signals && controls.telegram)) {
      return json({ ok: true, retried: 0, skipped: "controls_off" });
    }
    const cutoff = new Date(Date.now() - 5 * 60_000).toISOString();
    const { data: failedRows, error: failedError } = await db.from("telegram_deliveries").select("signal_id")
      .eq("status", "failed").lt("attempt_count", 6).lt("last_attempt_at", cutoff)
      .not("signal_id", "is", null).order("last_attempt_at").limit(500);
    if (failedError) return json({ ok: false, code: "retry_lookup_failed" }, 500);
    const signalIds = [...new Set((failedRows ?? []).map((row: { signal_id: string | null }) => row.signal_id).filter((id): id is string => Boolean(id)))];
    if (!signalIds.length) return json({ ok: true, retried: 0, failed_pending: 0 });
    const { data: activeSignals, error: activeError } = await db.from("trading_signals").select("id")
      .in("id", signalIds).in("symbol", ["XAUUSD", "BTCUSD"]).eq("status", "active");
    if (activeError) return json({ ok: false, code: "retry_signal_lookup_failed" }, 500);
    const activeIds = new Set((activeSignals ?? []).map((row: { id: string }) => row.id));
    const inactiveIds = signalIds.filter((id) => !activeIds.has(id));
    if (inactiveIds.length) {
      await db.from("telegram_deliveries").update({
        attempt_count: 6, last_attempt_at: new Date().toISOString(),
        error: "Signal is no longer active; automatic retry stopped.",
      }).eq("status", "failed").in("signal_id", inactiveIds);
    }
    const signalId = (activeSignals ?? [])[0]?.id;
    if (!signalId) return json({ ok: true, retried: 0, stopped: inactiveIds.length, failed_pending: 0 });
    const retryRequest = new Request(request.url, {
      method: "POST", headers: request.headers,
      body: JSON.stringify({ action: "signal", signal_id: signalId }),
    });
    const retryResponse = await handleMachine(retryRequest);
    const retryResult = await retryResponse.json().catch(() => ({ ok: false, status: retryResponse.status }));
    return json({ ok: retryResponse.ok, retried: 1, signal_id: signalId, result: retryResult });
  }

  if ((body.action !== "signal" && body.action !== "review") || !body.signal_id || !/^[0-9a-f-]{36}$/i.test(body.signal_id)) {
    return json({ ok: false, code: "bad_request" }, 400);
  }
  if (body.action === "review") return await askAdminsToReview(db, body.signal_id);
  return await deliverSignal(db, body.signal_id, controls);
}

// ---- Shaki-admin ------------------------------------------------------------------------------------
// A doubtful signal waits for an admin: ✅ Haa, dir sends it to everybody, ❌ Maya drops it, and an unanswered
// one expires (database job). Before that the signal is never delivered.
// deno-lint-ignore no-explicit-any
async function askAdminsToReview(db: any, signalId: string): Promise<Response> {
  const { data: signal } = await db.from("trading_signals").select("*").eq("id", signalId).maybeSingle();
  if (!signal || signal.review !== "pending") return json({ ok: true, skipped: "not_pending" });
  const { data: analysis } = await db.from("signal_analysis").select("details").eq("signal_id", signalId).maybeSingle();
  const details = (analysis?.details ?? {}) as { strategy?: string; timeframe?: string };
  const { data: strategyRow } = details.strategy ? await db.from("strategies").select("name").eq("key", details.strategy).maybeSingle() : { data: null };
  const fmt = (value: unknown) => value == null ? "—" : Number(value).toFixed(2);
  const text = [
    `<b>🤔 SHAKI · ${signal.symbol} ${String(signal.direction).toUpperCase()} · ${esc(strategyRow?.name ?? details.strategy ?? "")} · ${details.timeframe ?? "M5"}</b>`,
    `Entry ${fmt(signal.entry)} · SL ${fmt(signal.sl)} · TP1 ${fmt(signal.tp1)}${signal.tp2 == null ? "" : ` · TP2 ${fmt(signal.tp2)}`}${signal.tp3 == null ? "" : ` · TP3 ${fmt(signal.tp3)}`}`,
    `<b>Sababta:</b> ${esc(String(signal.review_reason ?? ""))}`,
    `Macaamiisha weli looma dirin. Jawaab ka hor ${twoZonesText(signal.review_expires_at)}; haddii kale lama dirayo.`,
  ].join("\n");
  const { data: admins } = await db.from("profiles").select("id").in("role", ["admin", "super_admin"]);
  const { data: links } = await db.from("telegram_links").select("chat_id").in("user_id", (admins ?? []).map((row: { id: string }) => row.id));
  const keyboard = { inline_keyboard: [[{ text: "✅ Haa, dir", callback_data: `rv:y:${signalId}` }, { text: "❌ Maya", callback_data: `rv:n:${signalId}` }]] };
  let sent = 0;
  for (const link of (links ?? []) as { chat_id: number }[]) if ((await send(Number(link.chat_id), text, keyboard)).ok) sent++;
  return json({ ok: sent > 0, review: true, sent });
}

/** ✅ / ❌ pressed in Telegram by an admin. */
async function decideReview(chat: number, telegramUserId: number, messageId: number | undefined, callbackId: string, approve: boolean, signalId: string) {
  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: link } = await db.from("telegram_links").select("user_id").eq("telegram_user_id", telegramUserId).eq("chat_id", chat).maybeSingle();
  const { data: profile } = link ? await db.from("profiles").select("role").eq("id", link.user_id).maybeSingle() : { data: null };
  if (!link || !profile || !["admin", "super_admin"].includes(String(profile.role))) {
    await tg("answerCallbackQuery", { callback_query_id: callbackId, text: "Admin oo keliya ayaa go'aamin kara." });
    return;
  }
  const now = new Date().toISOString();
  const { data: changed } = await db.from("trading_signals")
    .update(approve
      ? { review: "approved", reviewed_by: link.user_id, reviewed_at: now }
      : { review: "rejected", reviewed_by: link.user_id, reviewed_at: now, status: "invalidated", closed_at: now })
    .eq("id", signalId).eq("review", "pending").gt("review_expires_at", now).select("id");
  if (!changed?.length) {
    const { data: row } = await db.from("trading_signals").select("review").eq("id", signalId).maybeSingle();
    const why = row?.review === "approved" ? "Horay ayaa loo diray." : row?.review === "rejected" ? "Horay ayaa loo diiday." : "Waqtigii wuu dhammaaday, lama diri karo.";
    await tg("answerCallbackQuery", { callback_query_id: callbackId, text: why });
    if (messageId) await tg("editMessageReplyMarkup", { chat_id: chat, message_id: messageId, reply_markup: { inline_keyboard: [] } });
    return;
  }
  let note = "❌ Waa la diiday. Macaamiisha looma dirin.";
  if (approve) {
    const { data: setting } = await db.from("machine_settings").select("value").eq("key", "controls").maybeSingle();
    const result = await (await deliverSignal(db, signalId, (setting?.value ?? {}) as Record<string, boolean>)).json().catch(() => ({}));
    note = `✅ Waa la diray: ${Number(result.sent ?? 0)} qof.`;
  }
  await tg("answerCallbackQuery", { callback_query_id: callbackId, text: note });
  if (messageId) await tg("editMessageReplyMarkup", { chat_id: chat, message_id: messageId, reply_markup: { inline_keyboard: [] } });
  await send(chat, note);
}

/** Sends one signal to the admins and members with an active machine plan (🔔 with its chart). */
// deno-lint-ignore no-explicit-any
async function deliverSignal(db: any, signalId: string, controls: Record<string, boolean>): Promise<Response> {

  const [{ data: signal, error: signalError }, { data: analysis }] = await Promise.all([
    db.from("trading_signals").select("*").eq("id", signalId).maybeSingle(),
    db.from("signal_analysis").select("details").eq("signal_id", signalId).maybeSingle(),
  ]);
  if (signalError || !signal || !["XAUUSD", "BTCUSD"].includes(signal.symbol) || signal.status !== "active") {
    return json({ ok: false, code: "signal_not_found" }, 404);
  }
  // Machine 1 follows Admin → Controls; Machines 2 and 3 follow their own switches (machines.switches). Customers get a
  // Machine 2/3 signal only when the admin has opened that machine to them (switches.customer).
  const machineKey = String(signal.machine_key ?? "trend");
  const { data: machineInfo } = await db.from("machines").select("switches").eq("key", machineKey).maybeSingle();
  const machineSwitches = (machineInfo?.switches ?? {}) as Record<string, boolean>;
  const customersOpen = machineKey === "trend" || machineSwitches.customer === true;
  if (machineKey === "trend" ? !(controls.master && controls.auto && controls.signals && controls.telegram) : !(machineSwitches.master === true && machineSwitches.telegram !== false)) {
    return json({ ok: true, skipped: "controls_off", sent: 0 });
  }
  // A doubtful signal is sent only after an admin's ✅ (the column is absent before the review migration: auto).
  if (signal.review != null && !["auto", "approved"].includes(String(signal.review))) {
    return json({ ok: true, skipped: "awaiting_review", review: signal.review, sent: 0 });
  }

  const now = new Date().toISOString();
  if (signal.symbol === "BTCUSD") {
    const { data: btcSetting, error: btcSettingError } = await db.from("machine_settings").select("value").eq("key", "btc").maybeSingle();
    if (btcSettingError) return json({ ok: false, code: "btc_settings_lookup_failed" }, 500);
    const btc = (btcSetting?.value ?? {}) as Record<string, unknown>;
    if (btc.visibility !== "public" || btc.customer_delivery_enabled !== true || btc.member_telegram_enabled !== true) {
      return json({ ok: true, sent: 0, skipped: "btc_member_delivery_off" });
    }
  }
  const admins: { id: string }[] = [];
  const subscriptions: { user_id: string; plan_id: string }[] = [];
  const pageSize = 1000;

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from("profiles").select("id").in("role", ["admin", "super_admin"]).order("id").range(offset, offset + pageSize - 1);
    if (error) return json({ ok: false, code: "recipient_lookup_failed" }, 500);
    admins.push(...((data ?? []) as { id: string }[]));
    if ((data ?? []).length < pageSize) break;
  }
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db.from("subscriptions").select("user_id,plan_id")
      .eq("status", "active").lte("starts_at", now).gt("ends_at", now)
      .order("user_id").order("plan_id").range(offset, offset + pageSize - 1);
    if (error) return json({ ok: false, code: "recipient_lookup_failed" }, 500);
    subscriptions.push(...((data ?? []) as { user_id: string; plan_id: string }[]));
    if ((data ?? []).length < pageSize) break;
  }

  const planIds = [...new Set(subscriptions.map((row) => row.plan_id).filter(Boolean))];
  const machinePlanRows: { id: string; product_id: string }[] = [];
  for (let offset = 0; offset < planIds.length; offset += 500) {
    const { data, error } = await db.from("machine_plans").select("id,product_id").in("id", planIds.slice(offset, offset + 500));
    if (error) return json({ ok: false, code: "machine_plan_lookup_failed" }, 500);
    machinePlanRows.push(...((data ?? []) as { id: string; product_id: string }[]));
  }
  const productIds = [...new Set(machinePlanRows.map((row) => row.product_id).filter(Boolean))];
  const machineProductIds = new Set<string>();
  for (let offset = 0; offset < productIds.length; offset += 500) {
    const { data, error } = await db.from("products").select("id").in("id", productIds.slice(offset, offset + 500)).eq("kind", "machine");
    if (error) return json({ ok: false, code: "machine_product_lookup_failed" }, 500);
    for (const row of (data ?? []) as { id: string }[]) machineProductIds.add(row.id);
  }
  // Each machine is its own product: a signal goes only to subscribers of that machine's product (admins always).
  const { data: machineRow, error: machineError } = await db.from("machines").select("product_id").eq("key", String(signal.machine_key ?? "trend")).maybeSingle();
  if (machineError && !/machines/.test(String(machineError.message))) return json({ ok: false, code: "machine_lookup_failed" }, 500);
  const machineProduct = (machineRow?.product_id as string | undefined) ?? null;
  const machinePlanIds = new Set(machinePlanRows.filter((row) => machineProductIds.has(row.product_id) && (!machineProduct || row.product_id === machineProduct)).map((row) => row.id));
  const machineSubscriberIds = customersOpen ? subscriptions
    .filter((row) => machinePlanIds.has(row.plan_id))
    .map((row) => row.user_id) : [];
  // Admins receive operational signals; customers receive them only with an active XAUUSD machine plan.
  const eligible = new Set<string>([
    ...admins.map((row) => row.id),
    ...machineSubscriberIds,
  ]);
  if (!eligible.size) return json({ ok: true, sent: 0, skipped: 0, eligible: 0, linked: 0, unlinked: 0, reason: "no_eligible_recipients" });

  const eligibleIds = [...eligible];
  const linksByUser = new Map<string, { user_id: string; chat_id: number }>();
  for (let offset = 0; offset < eligibleIds.length; offset += 500) {
    const { data, error } = await db.from("telegram_links").select("user_id,chat_id")
      .in("user_id", eligibleIds.slice(offset, offset + 500)).order("user_id").limit(500);
    if (error) return json({ ok: false, code: "recipient_lookup_failed" }, 500);
    for (const link of (data ?? []) as { user_id: string; chat_id: number }[]) {
      if (!linksByUser.has(link.user_id)) linksByUser.set(link.user_id, link);
    }
  }
  const links = [...linksByUser.values()];
  const previousByUser = new Map<string, { id: string; status: string; attempt_count: number }>();
  const linkedIds = links.map((link) => link.user_id);
  for (let offset = 0; offset < linkedIds.length; offset += 500) {
    const { data, error } = await db.from("telegram_deliveries").select("id,user_id,status,attempt_count")
      .eq("signal_id", signal.id).in("user_id", linkedIds.slice(offset, offset + 500));
    if (error) return json({ ok: false, code: "delivery_lookup_failed" }, 500);
    for (const delivery of (data ?? []) as { id: string; user_id: string; status: string; attempt_count: number }[]) {
      if (!previousByUser.has(delivery.user_id) || delivery.status === "sent") previousByUser.set(delivery.user_id, delivery);
    }
  }

  const details = (analysis?.details ?? {}) as {
    strategy?: string; strategies?: string[]; timeframe?: string; rr?: number;
    reasons?: string[]; session?: string; order_type?: string;
    classification?: string; strategy_version?: string | number; invalidation?: string | null;
    /** Where the setup was found (zone, liquidity, CHoCH, pullback, entry): drawn on the chart. */
    marks?: ChartMarks | null;
  };
  const fmt = (value: number | string | null | undefined) => value == null ? "—" : Number(value).toFixed(2);
  const { data: strategyRows } = await db.from("strategies").select("key,name");
  const names = new Map(((strategyRows ?? []) as { key: string; name: string }[]).map((row) => [row.key, row.name]));
  const nameOf = (key: string) => key === "btc_day_trade" ? "Day Trade" : key === "btc_scalp" ? "Scalp" : key === "consensus" ? "Consensus" : key === "trend_pullback" ? "AURUM TREND" : key === "smc_htf" ? "LIQUIDITY HUNTER" : key === "news_reaction" ? "NEWS RADAR" : names.get(key) ?? key;
  const strategyLabel = Array.isArray(details.strategies) && details.strategies.length > 1
    ? details.strategies.map(nameOf).join(" + ")
    : nameOf(details.strategy ?? (details.strategies?.[0] ?? "XAUUSD strategy"));
  const timeframe = details.timeframe ?? "M5";
  const messageLines = [
    `<b>🔔 ENTRY · ${signal.symbol} ${String(signal.direction).toUpperCase()}${details.classification ? ` · ${esc(details.classification)}` : ""} · ${esc(strategyLabel)} · ${timeframe}</b>`,
    `<b>Entry:</b> ${fmt(signal.entry)}`,
    `<b>SL:</b> ${fmt(signal.sl)}`,
    `<b>${signal.tp2 == null ? "TP" : "TP1"}:</b> ${fmt(signal.tp1)}`,
    ...(signal.tp2 == null ? [] : [`<b>TP2:</b> ${fmt(signal.tp2)}`]),
    ...(signal.tp3 == null ? [] : [`<b>TP3:</b> ${fmt(signal.tp3)}`]),
    ...(typeof details.rr === "number" && Number.isFinite(details.rr) ? [`<b>RR:</b> 1:${details.rr.toFixed(2)}`] : []),
    ...(Array.isArray(details.reasons) && details.reasons[1] ? [`<b>Setup:</b> ${esc(details.reasons[1])}`, ...(details.reasons[2] ? [`<b>Confirmation:</b> ${esc(details.reasons[2])}`] : [])] : []),
    ...(details.invalidation ? [`<b>Invalid:</b> ${esc(details.invalidation.replace(/^invalid /, ""))}`] : []),
    ...(details.strategy_version ? [`<i>Strategy ${esc(String(details.strategy_version))}</i>`] : []),
    TIME_LINE,
  ];
  if (signal.symbol === "BTCUSD") messageLines.push("<i>Source: BiQuote indicative pricing · no trade execution.</i>");
  const message = messageLines.join("\n");
  // Each member reads the signal time on their own clock (saved at sign-in).
  const zones = new Map<string, string | null>();
  for (let offset = 0; offset < linkedIds.length; offset += 500) {
    const { data } = await db.from("profiles").select("id,timezone").in("id", linkedIds.slice(offset, offset + 500));
    for (const row of (data ?? []) as { id: string; timezone: string | null }[]) zones.set(row.id, row.timezone);
  }
  const messageFor = (userId: string) => message.replace(TIME_LINE, `🕐 ${localTimeText(signal.created_at, zones.get(userId))}`);

  let sent = 0, failed = 0, skipped = 0;
  const pending = links.filter((link) => previousByUser.get(link.user_id)?.status !== "sent");
  skipped = links.length - pending.length;

  let picture: Uint8Array | string | null = null;
  if (pending.length && message.length < 1000) {
    try {
      let candleQuery = db.from("market_candles").select("t,o,h,l,c").eq("symbol", signal.symbol).eq("tf", timeframe).lte("t", signal.created_at);
      if (signal.symbol === "BTCUSD") candleQuery = candleQuery.eq("source", "biquote");
      const { data: candleRows } = await candleQuery.order("t", { ascending: false }).limit(70);
      const candles = ((candleRows ?? []) as { t: string; o: number; h: number; l: number; c: number }[]).reverse()
        .map((k) => ({ t: Date.parse(k.t), o: Number(k.o), h: Number(k.h), l: Number(k.l), c: Number(k.c) }));
      if (candles.length >= 20) {
        const lines: ChartLine[] = [
          { label: "ENTRY", price: Number(signal.entry), color: COLORS.entry },
          { label: "SL", price: Number(signal.sl), color: COLORS.sl },
          { label: "TP1", price: Number(signal.tp1), color: COLORS.tp, dashed: true },
          ...(signal.tp2 == null ? [] : [{ label: "TP2", price: Number(signal.tp2), color: COLORS.tp, dashed: signal.tp3 != null }]),
          ...(signal.tp3 == null ? [] : [{ label: "TP3", price: Number(signal.tp3), color: COLORS.tp }]),
        ].filter((line) => Number.isFinite(line.price));
        const base = {
          title: `${signal.symbol} ${String(signal.direction).toUpperCase()} · ${strategyLabel} · ${timeframe}`,
          subtitle: `ENTRY ${fmt(signal.entry)} · ${twoZonesText(signal.created_at)}`,
          candles, lines, entryAt: Date.parse(signal.created_at),
          footer: [twoZonesText(candles[0].t).split(" · ")[0], twoZonesText(candles.at(-1)!.t).split(" · ")[0]] as [string, string],
        };
        // The setup's places when the scanner saved them; a plain Entry/SL/TP chart if they cannot be drawn.
        try {
          picture = await chartPng({ ...base, marks: details.marks ?? null });
        } catch (error) {
          console.error("chart marks", (error as Error).message);
          picture = await chartPng(base);
        }
      }
    } catch (error) {
      console.error("chart", (error as Error).message);
      picture = null;
    }
  }
  const deliver = async (chatId: number, userId: string) => {
    const text = messageFor(userId);
    if (picture) {
      const photo = await sendPhoto(chatId, picture, text);
      if (photo.ok) {
        if (photo.fileId) picture = photo.fileId;
        return { ok: true } as { ok: boolean; description?: string };
      }
      if (photo.code === 403 || photo.code === 429) return { ok: false, description: photo.description };
      console.error("photo", photo.description);
    }
    return await send(chatId, text);
  };

  // The first person gets the picture as an upload; everybody after that by Telegram's file id.
  const concurrency = 12;
  for (let offset = 0; offset < pending.length; offset += offset === 0 ? 1 : concurrency) {
    const batch = pending.slice(offset, offset === 0 ? 1 : offset + concurrency);
    const outcomes = await Promise.all(batch.map(async (link) => {
      const result = await deliver(Number(link.chat_id), link.user_id);
      const previousDelivery = previousByUser.get(link.user_id);
      const delivery = {
        signal_id: signal.id, user_id: link.user_id, chat_id: link.chat_id,
        status: result.ok ? "sent" : "failed",
        error: result.ok ? null : (result.description ?? "Telegram delivery failed").slice(0, 500),
        dedupe_key: `signal:${signal.id}:${link.user_id}`,
        attempt_count: (previousDelivery?.attempt_count ?? 0) + 1,
        last_attempt_at: new Date().toISOString(),
      };
      const saved = previousDelivery
        ? await db.from("telegram_deliveries").update({
            status: delivery.status, error: delivery.error, chat_id: delivery.chat_id,
            attempt_count: delivery.attempt_count, last_attempt_at: delivery.last_attempt_at,
          }).eq("id", previousDelivery.id)
        : await db.from("telegram_deliveries").insert(delivery);
      if (saved.error) console.error("delivery log", saved.error.message);
      return result.ok;
    }));
    sent += outcomes.filter(Boolean).length;
    failed += outcomes.filter((ok) => !ok).length;
  }
  return json({ ok: true, sent, failed, skipped, eligible: eligible.size, linked: links.length, unlinked: eligible.size - links.length });
}

Deno.serve((request) => {
  if (request.method !== "POST") return json({ ok: false }, 405);
  if (request.headers.has("x-machine-secret")) return handleMachine(request);
  return request.headers.has("x-telegram-bot-api-secret-token") ? handleTelegram(request) : handleAdmin(request);
});
