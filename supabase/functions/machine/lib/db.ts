// Database access for the engine (service role: the function is the only writer of engine tables).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { Candles, EngineSettings, Params, TF } from "../engine/types.ts";
import { DEFAULT_TRADE, TF_MS } from "../engine/types.ts";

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
  telegram_machine_alerts: boolean;
  backtesting: boolean;
  daily_backtest: boolean;
  /** Machine 1 simple switches (missing = ON): XAUUSD signals, SCALP (M30) and NORMAL (H1) classifications. */
  xauusd?: boolean;
  scalp?: boolean;
  normal?: boolean;
}

export async function loadSettings(db: DB): Promise<{ engine: EngineSettings; controls: Controls; btc: { visibility: "private" | "public"; day_trade_enabled: boolean; scalp_enabled: boolean; customer_delivery_enabled?: boolean; member_telegram_enabled?: boolean; execution_enabled?: boolean } }> {
  const rows = await must(db.from("machine_settings").select("key, value"), "settings") as { key: string; value: Record<string, unknown> }[];
  const get = (key: string) => rows.find((row) => row.key === key)?.value ?? {};
  const risk = get("risk") as Partial<EngineSettings["risk"]>;
  return {
    btc: { visibility: "private", day_trade_enabled: true, scalp_enabled: true, customer_delivery_enabled: false, member_telegram_enabled: false, execution_enabled: false, ...(get("btc") as { visibility?: "private" | "public"; day_trade_enabled?: boolean; scalp_enabled?: boolean; customer_delivery_enabled?: boolean; member_telegram_enabled?: boolean; execution_enabled?: boolean }) },
    controls: { master: false, auto: false, scanner: false, signals: false, telegram: false, telegram_machine_alerts: false, backtesting: false, daily_backtest: true, ...(get("controls") as Partial<Controls>) },
    engine: {
      trade: { ...DEFAULT_TRADE, ...(get("trade") as Partial<EngineSettings["trade"]>) },
      consensus: { mode: "strict", min_agree: 3, ...(get("consensus") as object) } as EngineSettings["consensus"],
      risk: { min_rr: 2, max_signals_per_day: 3, atr_period: 14, sl_atr_min: 0.5, sl_atr_max: 3, max_spread_points: null, late_entry_atr: 0.5, stale_data_seconds: 120, ...risk },
      news: { mode: "protection", impacts: ["high"], before_minutes: 30, after_minutes: 30, ...(get("news") as object) } as EngineSettings["news"],
      sessions: { list: [], ...(get("sessions") as object) } as EngineSettings["sessions"],
      market_hours: { tz: "America/New_York", open_day: 0, open_time: "18:00", close_day: 5, close_time: "17:00", break_start: "17:00", break_end: "18:00", ...(get("market_hours") as object) } as EngineSettings["market_hours"],
    },
  };
}

/** Current parameters and version of every strategy (the version the admin chose). */
export async function strategyParams(db: DB): Promise<{ params: Record<string, Params>; versions: Record<string, number> }> {
  const rows = await must(db.from("strategies").select("key, current_version, strategy_versions(version, params)"), "strategies") as
    { key: string; current_version: number; strategy_versions: { version: number; params: Params }[] }[];
  const params: Record<string, Params> = {};
  const versions: Record<string, number> = {};
  for (const row of rows) {
    params[row.key] = row.strategy_versions.find((v) => v.version === row.current_version)?.params ?? {};
    versions[row.key] = row.current_version;
  }
  return { params, versions };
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

/** Is a data source switched on in Admin → System → Data sources? (matched by its address) */
export async function sourceEnabled(db: DB, urlPart: string): Promise<boolean> {
  const { data } = await db.from("market_data_sources").select("enabled").ilike("base_url", `%${urlPart}%`).limit(1);
  return data?.[0]?.enabled !== false;
}

export async function markSource(db: DB, urlPart: string, error: string | null) {
  const patch = error ? { last_error: error.slice(0, 300) } : { last_ok_at: new Date().toISOString(), last_error: null };
  await db.from("market_data_sources").update(patch).ilike("base_url", `%${urlPart}%`);
}
