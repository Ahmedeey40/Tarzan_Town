"use server";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { DEFAULT_SETTINGS, SETTING_SCHEMAS, TIMEFRAMES, isSettingKey } from "@/lib/machine/settings";
import { botLang, botText } from "@/lib/machine/bot-texts";
import { siteUrl } from "@/lib/supabase/env";
import { sendMessage, telegramConfigured, tg, webhookSecret } from "@/lib/telegram";
import { nowpaymentsConfigured, npIpnSecret, npStatus } from "@/lib/nowpayments";

export type Result = { ok: boolean; message: string };
const UUID = /^[0-9a-f-]{36}$/i;

const done = (path: string, message: string): Result => {
  revalidatePath(path);
  revalidatePath("/admin/machine");
  return { ok: true, message };
};
const fail = (message: string, error?: { message?: string } | null): Result => {
  if (error) console.error("MACHINE ADMIN:", error.message);
  return { ok: false, message };
};

export async function saveMachineSetting(key: string, value: unknown): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !isSettingKey(key)) return fail(t("common.error"));
  const parsed = SETTING_SCHEMAS[key].safeParse(value);
  if (!parsed.success) return fail(`${t("common.error")} (${parsed.error.issues[0]?.path.join(".") || key})`);
  const { error } = await admin.db.from("machine_settings").upsert({ key, value: parsed.data });
  if (error) return fail(t("common.error"), error);
  return done("/admin/machine/controls", t("common.saved"));
}

export async function emergencyStop(): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  const { error } = await admin.db.from("machine_settings").upsert({ key: "controls", value: DEFAULT_SETTINGS.controls });
  if (error) return fail(t("common.error"), error);
  return done("/admin/machine/controls", t("common.saved"));
}

export async function setStrategyEnabled(id: string, enabled: boolean): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !UUID.test(id)) return fail(t("common.error"));
  const { error } = await admin.db.from("strategies").update({ enabled }).eq("id", id);
  if (error) return fail(t("common.error"), error);
  return done("/admin/machine/strategies", t("common.saved"));
}

export async function saveStrategyVersion(id: string, paramsText: string, notes: string): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !UUID.test(id)) return fail(t("common.error"));
  let params: unknown;
  try {
    params = JSON.parse(paramsText || "{}");
  } catch {
    return fail(t("m.badJson"));
  }
  if (!params || typeof params !== "object" || Array.isArray(params) || JSON.stringify(params).length > 20000) return fail(t("m.badJson"));
  const { data: strategy } = await admin.db.from("strategies").select("current_version").eq("id", id).maybeSingle();
  if (!strategy) return fail(t("common.error"));
  const { data: last } = await admin.db.from("strategy_versions").select("version").eq("strategy_id", id).order("version", { ascending: false }).limit(1).maybeSingle();
  const version = (last?.version ?? 0) + 1;
  const { error } = await admin.db.from("strategy_versions").insert({ strategy_id: id, version, params, notes: notes.trim().slice(0, 1000) || null, created_by: admin.user.id });
  if (error) return fail(t("common.error"), error);
  const { error: updateError } = await admin.db.from("strategies").update({ current_version: version }).eq("id", id);
  if (updateError) return fail(t("common.error"), updateError);
  return done("/admin/machine/strategies", t("common.saved"));
}

const jobSchema = z.object({
  name: z.string().trim().min(2).max(120),
  strategy_keys: z.array(z.string().regex(/^[a-z_]{2,40}$/)).min(1).max(20),
  timeframes: z.array(z.enum(TIMEFRAMES)).min(1).max(9),
  date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  data_source_id: z.string().regex(UUID).or(z.literal("")).optional(),
}).refine((job) => job.date_to >= job.date_from, { path: ["date_to"] });

export async function createBacktestJob(input: unknown): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues.some((issue) => ["strategy_keys", "timeframes"].includes(String(issue.path[0]))) ? t("m.pickOne") : t("common.error"));
  const { data: known } = await admin.db.from("strategies").select("key");
  const keys = new Set((known ?? []).map((row) => row.key));
  if (parsed.data.strategy_keys.some((key) => !keys.has(key))) return fail(t("common.error"));
  const { error } = await admin.db.from("backtest_jobs").insert({ ...parsed.data, data_source_id: parsed.data.data_source_id || null, created_by: admin.user.id });
  if (error) return fail(error.message.includes("10 backtest jobs") ? error.message : t("common.error"), error);
  return done("/admin/machine/backtests", t("common.saved"));
}

const MOVES: Record<string, { from: string[]; to: string }> = {
  pause: { from: ["queued", "running"], to: "paused" },
  resume: { from: ["paused"], to: "queued" },
  cancel: { from: ["queued", "running", "paused"], to: "cancelled" },
};

export async function moveBacktestJob(id: string, action: string): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  const move = MOVES[action];
  if (!admin || !move || !UUID.test(id)) return fail(t("common.error"));
  const { data, error } = await admin.db.from("backtest_jobs").update({ status: move.to }).eq("id", id).in("status", move.from).select("id");
  if (error) return fail(error.message.includes("10 backtest jobs") ? error.message : t("common.error"), error);
  if (!data?.length) return fail(t("common.error"));
  return done("/admin/machine/backtests", t("common.saved"));
}

export async function reviewPayment(id: string, approve: boolean, note: string): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !UUID.test(id)) return fail(t("common.error"));
  const { error } = await admin.db.rpc("admin_review_payment", { p_payment: id, p_approve: approve, p_note: note.trim().slice(0, 500) || null });
  if (error) return fail(error.message.includes("already reviewed") ? error.message : t("common.error"), error);
  revalidatePath("/admin/machine/subscriptions");
  return done("/admin/machine/payments", t("common.saved"));
}

export async function subscriptionAction(id: string, action: string, days: number | null, note: string): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !UUID.test(id) || !["suspend", "resume", "cancel", "extend"].includes(action)) return fail(t("common.error"));
  const { error } = await admin.db.rpc("admin_subscription_action", { p_sub: id, p_action: action, p_days: days, p_note: note.trim().slice(0, 500) || null });
  if (error) return fail(/Days must|Nothing changed/.test(error.message) ? error.message : t("common.error"), error);
  return done("/admin/machine/subscriptions", t("common.saved"));
}

/** Point Telegram at our webhook, store the secret's hash in the database and the bot's @username. */
export async function connectTelegramBot(): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  if (!telegramConfigured()) return fail(t("m.botNotSet"));
  const secret = webhookSecret();
  if (!/^[A-Za-z0-9_-]{16,256}$/.test(secret)) return fail("TELEGRAM_WEBHOOK_SECRET: use 16 to 256 letters, numbers, _ or -.");
  const me = await tg<{ username: string }>("getMe");
  if (!me.ok || !me.result?.username) return fail(t("m.telegramError"));
  const { error } = await admin.db.rpc("admin_set_bot_secret", { p_hash: createHash("sha256").update(secret).digest("hex") });
  if (error) return fail(t("common.error"), error);
  const hook = await tg("setWebhook", { url: siteUrl("/api/telegram/webhook"), secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
  if (!hook.ok) return fail(`${t("m.telegramError")} ${hook.description ?? ""}`.trim());
  await tg("setMyCommands", { commands: [{ command: "start", description: "Link your account" }, { command: "status", description: "Subscription status" }] });
  const { error: saveError } = await admin.db.from("settings").upsert({ key: "telegram_bot", value: { username: me.result.username }, updated_at: new Date().toISOString() });
  if (saveError) return fail(t("common.error"), saveError);
  return done("/admin/machine/telegram", t("m.botConnected"));
}

export async function sendTelegramTest(): Promise<Result> {
  const { t, locale } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  const { data: link } = await admin.db.from("telegram_links").select("chat_id").eq("user_id", admin.user.id).maybeSingle();
  if (!link) return fail(t("m.linkYourself"));
  const sent = await sendMessage(Number(link.chat_id), botText("test", botLang(locale)));
  return sent.ok ? { ok: true, message: t("m.testSent") } : fail(t("m.telegramError"));
}

/** Check the NOWPayments key, store the IPN secret's hash, and add the crypto payment method once. */
export async function connectNowPayments(): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  if (!nowpaymentsConfigured()) return fail(t("m.npNotSet"));
  const status = await npStatus();
  if (!status.ok) return fail(t("m.npDown"));
  const { error } = await admin.db.rpc("admin_set_payment_secret", { p_hash: createHash("sha256").update(npIpnSecret()).digest("hex") });
  if (error) return fail(t("common.error"), error);
  const { data: existing } = await admin.db.from("payment_methods").select("id").eq("kind", "nowpayments").limit(1).maybeSingle();
  if (!existing) {
    const { error: insertError } = await admin.db.from("payment_methods").insert({
      kind: "nowpayments", sort: 0, published: true,
      name: { en: "Crypto (NOWPayments)", so: "Crypto (NOWPayments)", ar: "عملات رقمية (NOWPayments)" },
      instructions: {
        en: "You will pay on the secure NOWPayments page (USDT and other coins). Your payment is checked automatically.",
        so: "Waxaad ku bixin doontaa bogga ammaanka ah ee NOWPayments (USDT iyo lacagaha kale ee crypto). Lacag-bixintaada si toos ah ayaa loo hubinayaa.",
        ar: "ستدفع عبر صفحة NOWPayments الآمنة (USDT وعملات أخرى). يتم التحقق من دفعتك تلقائياً.",
      },
    });
    if (insertError) return fail(t("common.error"), insertError);
  }
  revalidatePath("/admin/payment-methods");
  return done("/admin/machine/payments", t("m.npConnected"));
}
