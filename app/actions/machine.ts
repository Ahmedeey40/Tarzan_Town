"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getBotUsername } from "@/lib/machine/data";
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
