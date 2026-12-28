"use server";
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminDb } from "@/lib/admin/guard";
import { getT } from "@/lib/locale";
import { DEFAULT_SETTINGS, SETTING_SCHEMAS, TIMEFRAMES, isSettingKey } from "@/lib/machine/settings";
import { HISTORY_START, LIVE_ENTRY_TIMEFRAME, STRATEGY_RULES } from "@/lib/machine/strategy-rules";
import { callBot } from "@/lib/bot";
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
  if (key === "btc" && (value as { visibility?: string })?.visibility === "public") return fail("Public BTC delivery is locked until a separately licensed market-data provider is configured and verified. Coinbase BTC-USD remains private research only.");
  const parsed = SETTING_SCHEMAS[key].safeParse(value);
  if (!parsed.success) return fail(`${t("common.error")} (${parsed.error.issues[0]?.path.join(".") || key})`);
  const { error } = await admin.db.from("machine_settings").upsert({ key, value: parsed.data });
  if (error) return fail(t("common.error"), error);
  return done("/admin/machine/controls", t("common.saved"));
}

/** One switch, SignalNest style: "Shid 24/7" turns the machine, its scanner and live signals on; "Dami" turns them off.
 *  Telegram, alerts and backtests keep their own switches. */
export async function setMachineRunning(on: boolean): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  const { data: row, error: readError } = await admin.db.from("machine_settings").select("value").eq("key", "controls").maybeSingle();
  if (readError) return fail(t("common.error"), readError);
  const value = { ...DEFAULT_SETTINGS.controls, ...((row?.value ?? {}) as object), master: on, auto: on, scanner: on, signals: on };
  const parsed = SETTING_SCHEMAS.controls.safeParse(value);
  if (!parsed.success) return fail(t("common.error"));
  const { error } = await admin.db.from("machine_settings").upsert({ key: "controls", value: parsed.data });
  if (error) return fail(t("common.error"), error);
  revalidatePath("/admin/machine/controls");
  return done("/admin/machine", t("common.saved"));
}

export async function emergencyStop(): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  const { error } = await admin.db.from("machine_settings").upsert({ key: "controls", value: { ...DEFAULT_SETTINGS.controls, master: false, auto: false, scanner: false, signals: false, telegram: false, telegram_machine_alerts: false, backtesting: false, daily_backtest: false } });
  if (error) return fail(t("common.error"), error);
  return done("/admin/machine/controls", t("common.saved"));
}

export async function setStrategyEnabled(id: string, enabled: boolean): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !UUID.test(id)) return fail(t("common.error"));
  const { data: strategy, error: lookupError } = await admin.db.from("strategies")
    .select("key, implemented").eq("id", id).maybeSingle();
  if (lookupError || !strategy) return fail(t("common.error"), lookupError);
  if (enabled && strategy.implemented !== true) {
    return fail("This strategy is not implemented yet and cannot be enabled.");
  }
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
  const { data: strategy } = await admin.db.from("strategies").select("key, current_version").eq("id", id).maybeSingle();
  if (!strategy) return fail(t("common.error"));
  if (strategy.key === "bbr_fvg") {
    const value = params as Record<string, unknown>;
    const rr = value.rr;
    const expiry = value.expiry_bars;
    if (Object.keys(value).some((key) => !["rr", "expiry_bars"].includes(key)) || typeof rr !== "number" || !Number.isFinite(rr) || rr < 1 || rr > 10 || typeof expiry !== "number" || !Number.isInteger(expiry) || expiry < 1 || expiry > 50) {
      return fail("BBR + FVG settings must use RR 1–10 and expiry 1–50 M5 bars.");
    }
  }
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
  symbol: z.enum(["XAUUSD", "BTCUSD"]).default("XAUUSD"),
  strategy_keys: z.array(z.string().regex(/^[a-z_]{2,40}$/)).min(1).max(20),
  timeframes: z.array(z.enum(TIMEFRAMES)).min(1).max(9),
  date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  data_source_id: z.string().regex(UUID).or(z.literal("")).optional(),
  params: z.object({
    spread: z.preprocess((v) => (v === "" || v === null || v === undefined ? undefined : v), z.coerce.number().min(0).max(50).optional()),
    slippage: z.preprocess((v) => (v === "" || v === null || v === undefined ? undefined : v), z.coerce.number().min(0).max(50).optional()),
    breakeven: z.boolean().optional(),
    risk: SETTING_SCHEMAS.risk.optional(),
    trade: SETTING_SCHEMAS.trade.optional(),
    strategy_params: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  }).optional(),
})
  .refine((job) => job.date_to >= job.date_from, { path: ["date_to"] })
  .refine((job) => !job.strategy_keys.includes("bbr_fvg") || job.timeframes.includes("M5"), { path: ["timeframes"] })
  .refine((job) => job.symbol === "XAUUSD" ? !job.strategy_keys.includes("crypto_trend") : job.strategy_keys.length === 1 && job.strategy_keys[0] === "crypto_trend" && job.timeframes.length > 0 && job.timeframes.every((tf) => tf === "M5" || tf === "M15"), { path: ["symbol"] })
  .refine((job) => job.symbol === "XAUUSD" || Date.parse(job.date_from + "T00:00:00Z") >= Date.now() - 45 * 86_400_000, { path: ["date_from"] });

export async function createBacktestJob(input: unknown): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  const parsed = jobSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues.some((issue) => ["strategy_keys", "timeframes"].includes(String(issue.path[0]))) ? t("m.pickOne") : t("common.error"));
  const { data: known } = await admin.db.from("strategies").select("key");
  const keys = new Set((known ?? []).map((row) => row.key));
  if (parsed.data.strategy_keys.some((key) => !keys.has(key))) return fail(t("common.error"));
  const { error } = await admin.db.from("backtest_jobs").insert({ ...parsed.data, params: parsed.data.params ?? {}, data_source_id: parsed.data.data_source_id || null, created_by: admin.user.id });
  if (error) return fail(error.message.includes("10 backtest jobs") ? error.message : t("common.error"), error);
  return done("/admin/machine/backtests", t("common.saved"));
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const periodSchema = z.object({ date_from: z.string().regex(DAY), date_to: z.string().regex(DAY) })
  .refine((v) => v.date_to >= v.date_from, { path: ["date_to"] })
  .refine((v) => v.date_from >= HISTORY_START, { path: ["date_from"] })
  .refine((v) => v.date_to <= new Date().toISOString().slice(0, 10), { path: ["date_to"] });

/**
 * One-click XAUUSD backtest: Admin chooses only the period. Every strategy that is ON runs with its own rules,
 * the live timeframes (M5 entry, H1 setup, H4 context) and the live Risk and Trade settings, so the report
 * shows what the live machine would have sent in that period.
 */
export async function startMachineBacktest(input: unknown): Promise<Result> {
  const { t, locale } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  const parsed = periodSchema.safeParse(input);
  if (!parsed.success) {
    const early = parsed.error.issues.some((issue) => issue.path[0] === "date_from");
    return fail(early
      ? (locale === "so" ? `Xogta dahabku waxay bilaabantaa ${HISTORY_START}.` : locale === "ar" ? `تبدأ بيانات الذهب في ${HISTORY_START}.` : `Gold history starts on ${HISTORY_START}.`)
      : t("common.error"));
  }
  const { data: on, error: onError } = await admin.db.from("strategies").select("key")
    .eq("enabled", true).eq("implemented", true).order("sort");
  if (onError) return fail(t("common.error"), onError);
  const keys = (on ?? []).map((row) => row.key as string).filter((key) => key in STRATEGY_RULES);
  if (!keys.some((key) => STRATEGY_RULES[key].role === "primary")) {
    return fail(locale === "so" ? "Ma jiro strategy ON ah oo trade samayn kara." : locale === "ar" ? "لا توجد استراتيجية مفعّلة تستطيع التداول." : "No strategy that can trade is ON.");
  }
  const { date_from, date_to } = parsed.data;
  const label = locale === "so" ? "Mashiinka" : locale === "ar" ? "الآلة" : "Machine";
  const { error } = await admin.db.from("backtest_jobs").insert({
    name: `${label} ${date_from} → ${date_to}`,
    symbol: "XAUUSD",
    strategy_keys: keys,
    timeframes: [LIVE_ENTRY_TIMEFRAME],
    date_from,
    date_to,
    params: {},
    data_source_id: null,
    created_by: admin.user.id,
  });
  if (error) return fail(/10 backtest jobs|is OFF in Admin/.test(error.message) ? error.message : t("common.error"), error);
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

/** Delete a finished, failed or cancelled job (its trades and report go with it). */
export async function deleteBacktestJob(id: string): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin || !UUID.test(id)) return fail(t("common.error"));
  const { data, error } = await admin.db.from("backtest_jobs").delete().eq("id", id).in("status", ["done", "failed", "cancelled"]).select("id");
  if (error || !data?.length) return fail(t("common.error"), error);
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
const BOT_ERRORS: Record<string, string> = {
  not_set: "m.botNotSet", bad_secret: "m.badSecret", telegram: "m.telegramError", no_function: "m.noFunction", not_linked: "m.linkYourself",
};
const botFail = (t: (key: string) => string, code?: string, detail?: string | null) =>
  fail(`${t(BOT_ERRORS[code ?? ""] ?? "common.error")}${detail ? ` ${detail}` : ""}`);

/** Ask the Supabase bot function to check the token, store the secret's hash, and point Telegram's webhook at itself. */
export async function connectTelegramBot(): Promise<Result> {
  const { t } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  const result = await callBot<{ ok: boolean; code?: string; detail?: string | null }>(admin.db, { action: "connect" });
  if (!result.ok) return botFail(t, result.code, result.detail);
  return done("/admin/machine/telegram", t("m.botConnected"));
}

export async function sendTelegramTest(): Promise<Result> {
  const { t, locale } = getT();
  const admin = await adminDb();
  if (!admin) return fail(t("common.error"));
  const result = await callBot(admin.db, { action: "test", lang: locale });
  return result.ok ? { ok: true, message: t("m.testSent") } : botFail(t, result.code);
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
