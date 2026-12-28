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

/** One machine as everybody may see it (public.machine_catalog): state, live results since launch, evidence. */
export type CatalogRow = {
  key: "trend" | "structure" | "news" | string; product_id: string | null; slug: string | null; sort: number; name: Text; strategy_version: string;
  stage: string; customer_open: boolean; running: boolean; worker_status: string | null; worker_seen: string | null; market: string | null;
  signals: number; closed: number; wins: number; net_r: number;
  evidence: { stage?: string; until?: string; note?: string; items?: { label: string; period: string; trades: number; win_rate?: number; profit_factor?: number; total_r?: number; max_drawdown_r?: number; range_usd?: number; up_pct?: number }[] };
};

export const getCatalog = cache(async () => {
  const db = supabaseServer();
  if (!db) return [] as CatalogRow[];
  const { data } = await db.rpc("machine_catalog");
  return ((data ?? []) as CatalogRow[]).map((row) => ({ ...row, net_r: Number(row.net_r) }));
});

export const machineNumber = (key: string) => (key === "trend" ? 1 : key === "structure" ? 2 : key === "news" ? 3 : 0);

/** The person's plans per machine product (active, starting later or ended), newest end first. */
export async function myMachines(userId: string) {
  const db = supabaseServer();
  if (!db) return [] as { id: string; status: string; starts_at: string; ends_at: string; plan: { name: Text; product_id: string; duration_days: number } | null }[];
  const { data } = await db.from("subscriptions").select("id, status, starts_at, ends_at, plan:machine_plans(name, product_id, duration_days)").eq("user_id", userId).order("ends_at", { ascending: false });
  return (data ?? []) as unknown as { id: string; status: string; starts_at: string; ends_at: string; plan: { name: Text; product_id: string; duration_days: number } | null }[];
}

/** Approved reviews of one machine product. */
export const productReviews = cache(async (productId: string) => {
  const db = supabaseServer();
  if (!db) return [] as { id: string; name: string; role: string | null; body: string; rating: number; created_at: string }[];
  const { data } = await db.from("testimonials").select("id, name, role, body, rating, created_at").eq("product_id", productId).eq("status", "approved").order("created_at", { ascending: false }).limit(12);
  return (data ?? []) as { id: string; name: string; role: string | null; body: string; rating: number; created_at: string }[];
});

/** Is the plan's machine open to customers (Machine 2 stays admin-only during its forward test)? */
export async function planOpen(planId: string) {
  const db = supabaseServer();
  if (!db) return false;
  const { data: plan } = await db.from("machine_plans").select("product_id").eq("id", planId).maybeSingle();
  if (!plan) return false;
  const row = (await getCatalog()).find((c) => c.product_id === (plan as { product_id: string }).product_id);
  return row ? row.customer_open : true;
}

/** XAUUSD market session at a moment: Sunday 18:00 to Friday 17:00 New York, daily break 17:00-18:00. */
export function goldSession(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((p) => [p.type, p.value]));
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(String(parts.weekday));
  const minute = Number(parts.hour) * 60 + Number(parts.minute);
  if (day === 6 || (day === 5 && minute >= 17 * 60) || (day === 0 && minute < 18 * 60)) return "closed" as const;
  if (minute >= 17 * 60 && minute < 18 * 60) return "break" as const;
  return "open" as const;
}
