import "server-only";
import { cache } from "react";
import type { Text } from "../i18n";
import { supabaseServer } from "../supabase/server";

export type Plan = { id: string; name: Text; description: Text; price: number; currency: string; duration_days: number; published: boolean; sort: number };
export type PayMethod = { id: string; name: Text; kind: "manual" | "nowpayments"; instructions: Text; account_name: string | null; account_number: string | null };
export type Signal = { id: string; symbol: string; direction: "buy" | "sell"; entry: number; sl: number; tp1: number; tp2: number | null; tp3: number | null; status: string; created_at: string; closed_at: string | null };
export type SignalUpdate = { id: string; signal_id: string; kind: string; price: number | null; new_sl: number | null; reason: string | null; created_at: string };

/** The Trading Machine product (visitors see it only when published; the admin always). */
export const getMachineProduct = cache(async () => {
  const db = supabaseServer();
  if (!db) return null;
  const { data } = await db.from("products").select("*").eq("kind", "machine").order("created_at").limit(1).maybeSingle();
  return data as (Record<string, unknown> & { id: string; slug: string; name: Text; summary: Text; description: Text; image_url: string | null; published: boolean }) | null;
});

export const listPlans = cache(async (productId: string) => {
  const db = supabaseServer();
  if (!db) return [] as Plan[];
  const { data } = await db.from("machine_plans").select("*").eq("product_id", productId).eq("published", true).order("sort").order("created_at");
  return (data ?? []) as Plan[];
});

export const listMethods = cache(async () => {
  const db = supabaseServer();
  if (!db) return [] as PayMethod[];
  const { data } = await db.from("payment_methods").select("id, name, kind, instructions, account_name, account_number").eq("published", true).order("sort").order("created_at");
  return (data ?? []) as PayMethod[];
});

/** The bot's @username, saved when the admin connects the bot (public, not secret). */
export const getBotUsername = cache(async () => {
  const db = supabaseServer();
  if (!db) return "";
  const { data } = await db.from("settings").select("value").eq("key", "telegram_bot").maybeSingle();
  const name = (data?.value as { username?: string } | null)?.username ?? "";
  return /^[A-Za-z0-9_]{5,32}$/.test(name) ? name : "";
});

/** Everything the signed-in person sees on Dashboard → XAUUSD. */
export async function myMachine(userId: string) {
  const db = supabaseServer();
  if (!db) return null;
  const [subs, payments, link, signals] = await Promise.all([
    db.from("subscriptions").select("id, status, starts_at, ends_at, plan:machine_plans(name)").eq("user_id", userId).order("ends_at", { ascending: false }),
    db.from("payments").select("id, amount, currency, reference, status, admin_note, gateway_status, created_at, plan:machine_plans(name), method:payment_methods(name)").eq("user_id", userId).order("created_at", { ascending: false }).limit(20),
    db.from("telegram_links").select("username, linked_at").eq("user_id", userId).maybeSingle(),
    db.from("trading_signals").select("*").order("created_at", { ascending: false }).limit(50),
  ]);
  const list = (signals.data ?? []) as Signal[];
  const updates = list.length
    ? ((await db.from("signal_updates").select("*").in("signal_id", list.map((s) => s.id)).order("created_at")).data ?? []) as SignalUpdate[]
    : [];
  return {
    subscriptions: (subs.data ?? []) as unknown as { id: string; status: string; starts_at: string; ends_at: string; plan: { name: Text } | null }[],
    payments: (payments.data ?? []) as unknown as { id: string; amount: number; currency: string; reference: string; status: string; admin_note: string | null; gateway_status: string | null; created_at: string; plan: { name: Text } | null; method: { name: Text } | null }[],
    telegram: link.data as { username: string | null; linked_at: string } | null,
    signals: list,
    updates,
  };
}

/** Subscription state as shown to people: expired and "starts later" are computed from the dates. */
export function subState(sub: { status: string; starts_at: string; ends_at: string }, now = Date.now()) {
  if (sub.status !== "active") return sub.status;
  if (new Date(sub.ends_at).getTime() <= now) return "expired";
  if (new Date(sub.starts_at).getTime() > now) return "scheduled";
  return "active";
}

export function money(amount: number, currency: string, locale: string) {
  try {
    return new Intl.NumberFormat(locale === "ar" ? "ar" : locale === "so" ? "so-SO" : "en-US", { style: "currency", currency }).format(Number(amount));
  } catch {
    return `${amount} ${currency}`;
  }
}
