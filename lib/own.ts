import "server-only";
import { supabaseServer } from "./supabase/server";

/** The signed-in person's own rows (Row Level Security shows only theirs). */
export async function ownRows<T>(table: "posts" | "takes" | "testimonials", userId: string, columns = "*") {
  const db = supabaseServer();
  if (!db) return [] as T[];
  const owner = table === "testimonials" ? "user_id" : "author_id";
  const { data } = await db.from(table).select(columns).eq(owner, userId).order("created_at", { ascending: false });
  return (data ?? []) as T[];
}
