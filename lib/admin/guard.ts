import "server-only";
import { supabaseServer } from "../supabase/server";

/** The database client of a confirmed admin, or null. The database checks it again on every query (RLS). */
export async function adminDb() {
  const db = supabaseServer();
  if (!db) return null;
  const { data } = await db.auth.getUser();
  if (!data.user) return null;
  const { data: isAdmin } = await db.rpc("is_admin");
  return isAdmin === true ? { db, user: data.user } : null;
}
