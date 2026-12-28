import "server-only";
import { adminDb } from "../admin/guard";
import { readSettings } from "./settings";

/** Settings and worker state for the Trading Machine pages (admin only; RLS checks again). */
export async function machineAdmin() {
  const admin = await adminDb();
  if (!admin) return null;
  const [settings, workers] = await Promise.all([
    admin.db.from("machine_settings").select("key, value"),
    admin.db.from("worker_heartbeats").select("*").order("worker"),
  ]);
  const heartbeats = (workers.data ?? []) as { worker: string; status: string; last_seen: string; info: Record<string, unknown> }[];
  // The XAUUSD scanner writes only when a new M5 candle has closed (every 5 minutes), so it is offline only after two
  // missed scans (11 minutes, as in the machine's own alerts). The news calendar refreshes every 30 minutes.
  const window = (worker: string) => (worker === "signal_scanner" ? 11 : worker === "news_calendar" ? 35 : 3) * 60 * 1000;
  const fresh = (beat: { worker?: string; last_seen: string }) => Date.now() - new Date(beat.last_seen).getTime() < window(beat.worker ?? "");
  return { ...admin, settings: readSettings(settings.data), heartbeats, fresh, online: (name: string) => heartbeats.some((beat) => beat.worker === name && fresh(beat)) };
}

/** Emails for user ids (from the admin-only admin_users() list). */
export async function emailsById(db: NonNullable<Awaited<ReturnType<typeof machineAdmin>>>["db"]) {
  const { data } = await db.rpc("admin_users");
  return new Map(((data ?? []) as { id: string; email: string; full_name: string }[]).map((row) => [row.id, row]));
}
