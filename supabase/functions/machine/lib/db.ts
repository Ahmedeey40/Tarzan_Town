// Database access for the engine (service role: the function is the only writer of engine tables).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Candles, EngineSettings, Params, TF } from "../engine/types.ts";
import { TF_MS } from "../engine/types.ts";

export type DB = SupabaseClient;

export function serviceDb(): DB {
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function must<T>(promise: PromiseLike<{ data: T; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await promise;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

export interface Controls {
  master: boolean;
  auto: boolean;
  scanner: boolean;
  signals: boolean;
  telegram: boolean;
  backtesting: boolean;
}

export async function loadSettings(db: DB): Promise<{ engine: EngineSettings; controls: Controls }> {
  const rows = await must(db.from("machine_settings").select("key, value"), "settings") as { key: string; value: Record<string, unknown> }[];
  const get = (key: string) => rows.find((row) => row.key === key)?.value ?? {};
  const risk = get("risk") as Partial<EngineSettings["risk"]>;
  return {
    controls: { master: false, auto: false, scanner: false, signals: false, telegram: false, backtesting: false, ...(get("controls") as Partial<Controls>) },
    engine: {
      consensus: { mode: "strict", min_agree: 3, ...(get("consensus") as object) } as EngineSettings["consensus"],
      risk: { min_rr: 2, max_signals_per_day: 3, atr_period: 14, sl_atr_min: 0.5, sl_atr_max: 3, max_spread_points: null, late_entry_atr: 0.5, stale_data_seconds: 120, ...risk },
      news: { mode: "protection", impacts: ["high"], before_minutes: 30, after_minutes: 30, ...(get("news") as object) } as EngineSettings["news"],
      sessions: { list: [], ...(get("sessions") as object) } as EngineSettings["sessions"],
      market_hours: { tz: "America/New_York", open_day: 0, open_time: "18:00", close_day: 5, close_time: "17:00", break_start: "17:00", break_end: "18:00", ...(get("market_hours") as object) } as EngineSettings["market_hours"],
    },
  };
}

/** Current parameters of every strategy (the version the admin chose). */
export async function strategyParams(db: DB): Promise<Record<string, Params>> {
  const rows = await must(db.from("strategies").select("key, current_version, strategy_versions(version, params)"), "strategies") as
    { key: string; current_version: number; strategy_versions: { version: number; params: Params }[] }[];
  const out: Record<string, Params> = {};
  for (const row of rows) out[row.key] = row.strategy_versions.find((v) => v.version === row.current_version)?.params ?? {};
  return out;
}

export async function candles(db: DB, symbol: string, tf: TF, from: number, to: number): Promise<Candles> {
  const data = await must(db.rpc("machine_candles", { p_symbol: symbol, p_tf: tf, p_from: new Date(from).toISOString(), p_to: new Date(to).toISOString() }), `candles ${tf}`) as
    { t: number[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[]; sp: number[] };
  return { tf, ms: TF_MS[tf], t: data.t.map(Number), o: data.o, h: data.h, l: data.l, c: data.c, v: data.v, sp: data.sp };
}

export async function heartbeat(db: DB, worker: string, status: string, info: Record<string, unknown> = {}) {
  await db.from("worker_heartbeats").upsert({ worker, status, last_seen: new Date().toISOString(), info });
}

export async function log(db: DB, worker: string, level: "info" | "warning" | "error", message: string, details: Record<string, unknown> = {}) {
  await db.from("machine_logs").insert({ worker, level, message: message.slice(0, 500), details });
}
