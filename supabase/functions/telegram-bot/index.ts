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

async function handleTelegram(request: Request) {
  if (!SECRET || !sameText(request.headers.get("x-telegram-bot-api-secret-token") ?? "", SECRET)) return json({ ok: false }, 401);
  const update = (await request.json().catch(() => null)) as Update | null;
  const message = update?.message;
  if (!message?.from || message.from.is_bot || !message.chat || message.chat.type !== "private") return json({ ok: true });
  const l = lang(message.from.language_code);
  const chat = message.chat.id;
  const words = (message.text ?? "").trim();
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
    await tg("setMyCommands", { commands: [{ command: "start", description: "Link your account" }, { command: "status", description: "Subscription status" }] });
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

Deno.serve((request) => {
  if (request.method !== "POST") return json({ ok: false }, 405);
  return request.headers.has("x-telegram-bot-api-secret-token") ? handleTelegram(request) : handleAdmin(request);
});
