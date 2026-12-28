"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getBotUsername } from "@/lib/machine/data";
import { createInvoice, nowpaymentsConfigured } from "@/lib/nowpayments";
import { siteUrl } from "@/lib/supabase/env";
import { getT } from "@/lib/locale";
import { supabaseServer } from "@/lib/supabase/server";
import { TIMEFRAMES } from "@/lib/machine/settings";

export type MachineResult = { ok: boolean; message: string; url?: string };
const UUID = /^[0-9a-f-]{36}$/i;

async function viewer() {
  const db = supabaseServer();
  if (!db) return { db: null, user: null };
  const { data } = await db.auth.getUser();
  return { db, user: data.user };
}

const paymentSchema = z.object({
  plan: z.string().regex(UUID),
  method: z.string().regex(UUID),
  reference: z.string().trim().min(3).max(80),
  payer_phone: z.string().trim().max(30).optional(),
});

/** The person tells us they paid; the admin checks it before anything opens. */
export async function submitPayment(_: MachineResult | null, form: FormData): Promise<MachineResult> {
  const { t } = getT();
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("mp.loginToBuy") };
  const parsed = paymentSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, message: t("common.error") };
  const { error } = await db.from("payments").insert({
    user_id: user.id, plan_id: parsed.data.plan, method_id: parsed.data.method, reference: parsed.data.reference,
    payer_phone: parsed.data.payer_phone || null, amount: 0, currency: "USD", // the database takes the real price from the plan
  });
  if (error) {
    if (error.code === "23505") return { ok: false, message: t("mp.duplicate") };
    if (/3 payments|not available/.test(error.message)) return { ok: false, message: error.message };
    console.error("PAYMENT", error.message);
    return { ok: false, message: t("common.error") };
  }
  revalidatePath("/dashboard/machine");
  return { ok: true, message: t("mp.submitted") };
}

/** Crypto payment: make our payment row, then a NOWPayments invoice for the plan price, and send the person there. */
export async function startCryptoPayment(planId: string, methodId: string): Promise<MachineResult> {
  const { t } = getT();
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("mp.loginToBuy") };
  if (!UUID.test(planId) || !UUID.test(methodId) || !nowpaymentsConfigured()) return { ok: false, message: t("common.error") };
  const { data: method } = await db.from("payment_methods").select("kind").eq("id", methodId).eq("published", true).maybeSingle();
  if (method?.kind !== "nowpayments") return { ok: false, message: t("common.error") };
  const reference = `NP-${crypto.randomUUID().slice(0, 13)}`;
  const { data: payment, error } = await db.from("payments")
    .insert({ user_id: user.id, plan_id: planId, method_id: methodId, reference, amount: 0, currency: "USD" })
    .select("id, amount, currency").single();
  if (error || !payment) {
    if (error && /3 payments|not available/.test(error.message)) return { ok: false, message: error.message };
    console.error("CRYPTO PAYMENT", error?.message);
    return { ok: false, message: t("common.error") };
  }
  const { data: plan } = await db.from("machine_plans").select("name").eq("id", planId).maybeSingle();
  const invoice = await createInvoice({
    price_amount: Number(payment.amount),
    price_currency: String(payment.currency).toLowerCase(),
    order_id: payment.id,
    order_description: `XAUUSD Machine — ${(plan?.name as { en?: string } | null)?.en ?? "plan"}`.slice(0, 120),
    ipn_callback_url: siteUrl("/api/payments/nowpayments"),
    success_url: siteUrl("/dashboard/machine?paid=1"),
    cancel_url: siteUrl(`/checkout?plan=${planId}`),
  });
  if (!invoice.ok || !invoice.data?.invoice_url) return { ok: false, message: t("mp.gatewayDown") };
  const { error: attachError } = await db.rpc("attach_payment_invoice", { p_payment: payment.id, p_invoice: String(invoice.data.id) });
  if (attachError) {
    console.error("CRYPTO ATTACH", attachError.message);
    return { ok: false, message: t("common.error") };
  }
  return { ok: true, message: "", url: invoice.data.invoice_url };
}

/** A one-time link that opens the bot with this person's code. */
export async function createTelegramLink(): Promise<MachineResult> {
  const { t } = getT();
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("common.error") };
  const bot = await getBotUsername();
  if (!bot) return { ok: false, message: t("md.botSoon") };
  const { data, error } = await db.rpc("create_telegram_link_token");
  if (error || typeof data !== "string") return { ok: false, message: error?.message?.includes("Too many") ? error.message : t("common.error") };
  return { ok: true, message: "", url: `https://t.me/${bot}?start=${data}` };
}

export async function unlinkTelegram(): Promise<MachineResult> {
  const { t } = getT();
  const { db, user } = await viewer();
  if (!db || !user) return { ok: false, message: t("common.error") };
  const { error } = await db.rpc("unlink_telegram");
  if (error) return { ok: false, message: t("common.error") };
  revalidatePath("/dashboard/machine");
  return { ok: true, message: t("common.saved") };
}


const userBacktestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  strategy_keys: z.array(z.string().regex(/^[a-z_]{2,40}$/)).min(1).max(20),
  timeframes: z.array(z.enum(TIMEFRAMES)).min(1).max(7),
  date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
}).refine((job) => job.date_to >= job.date_from, { path: ["date_to"] })
  .refine((job) => job.date_from >= "2017-01-19", { path: ["date_from"] })
  .refine((job) => job.date_to <= new Date().toISOString().slice(0, 10), { path: ["date_to"] })
  .refine((job) => { const date = new Date(job.date_from + "T00:00:00Z"); return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === job.date_from; }, { path: ["date_from"] })
  .refine((job) => { const date = new Date(job.date_to + "T00:00:00Z"); return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === job.date_to; }, { path: ["date_to"] })
  .refine((job) => !job.strategy_keys.includes("bbr_fvg") || (job.timeframes.length === 1 && job.timeframes[0] === "M5"), { path: ["timeframes"] })
  .refine((job) => !job.strategy_keys.includes("crypto_trend"), { path: ["strategy_keys"] })
  .refine((job) => job.strategy_keys.some((key) => ["ict", "smc", "amd", "sr", "price_action", "bbr_fvg", "breakout"].includes(key)), { path: ["strategy_keys"] });

/** Every signed-in user may run XAUUSD research backtests; paid subscription is only required for live signals. */
export async function createUserBacktestJob(form: FormData): Promise<void> {
  const { db, user } = await viewer();
  if (!db || !user) redirect("/login");
  const parsed = userBacktestSchema.safeParse({
    name: form.get("name"),
    strategy_keys: form.getAll("strategy_keys").map(String),
    timeframes: form.getAll("timeframes").map(String),
    date_from: form.get("date_from"),
    date_to: form.get("date_to"),
  });
  if (!parsed.success) redirect("/dashboard/machine/backtests?error=invalid");

  const { data: available, error: strategyError } = await db.from("strategies")
    .select("key").eq("implemented", true).eq("enabled", true).neq("key", "crypto_trend").neq("key", "btc_setup").in("key", parsed.data.strategy_keys);
  if (strategyError || (available ?? []).length !== parsed.data.strategy_keys.length) {
    redirect("/dashboard/machine/backtests?error=strategy");
  }

  const { error } = await db.from("backtest_jobs").insert({
    name: parsed.data.name,
    symbol: "XAUUSD",
    strategy_keys: parsed.data.strategy_keys,
    timeframes: parsed.data.timeframes,
    date_from: parsed.data.date_from,
    date_to: parsed.data.date_to,
    params: {},
    data_source_id: null,
    status: "queued",
    progress: 0,
    created_by: user.id,
  });
  if (error) {
    console.error("USER BACKTEST:", error.message);
    redirect("/dashboard/machine/backtests?error=queue");
  }
  revalidatePath("/dashboard/machine/backtests");
  redirect("/dashboard/machine/backtests?queued=1");
}
