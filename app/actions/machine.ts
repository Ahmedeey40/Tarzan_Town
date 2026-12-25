"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getBotUsername } from "@/lib/machine/data";
import { createInvoice, nowpaymentsConfigured } from "@/lib/nowpayments";
import { siteUrl } from "@/lib/supabase/env";
import { getT } from "@/lib/locale";
import { supabaseServer } from "@/lib/supabase/server";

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
