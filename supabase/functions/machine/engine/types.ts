// Shared types for the XAUUSD engine. Pure TypeScript: runs in the Supabase Edge Function and in tests.

export type TF = "M1" | "M5" | "M15" | "M30" | "H1" | "H4" | "D1";
export const TF_MS: Record<TF, number> = {
  M1: 60_000, M5: 300_000, M15: 900_000, M30: 1_800_000, H1: 3_600_000, H4: 14_400_000, D1: 86_400_000,
};
export const ENGINE_TFS: TF[] = ["M1", "M5", "M15", "M30", "H1", "H4", "D1"];
export const isTF = (value: string): value is TF => (ENGINE_TFS as string[]).includes(value);

/** The setup and context timeframes used for each entry timeframe. */
export const LADDER: Record<TF, { setup: TF; context: TF }> = {
  M1: { setup: "M15", context: "H1" },
  M5: { setup: "H1", context: "H4" },
  M15: { setup: "H1", context: "H4" },
  M30: { setup: "H4", context: "D1" },
  H1: { setup: "H4", context: "D1" },
  H4: { setup: "D1", context: "D1" },
  D1: { setup: "D1", context: "D1" },
};

/** Candles of one timeframe, oldest first. t is the open time in UTC milliseconds. Prices are bid. sp is the spread in price units. */
export interface Candles {
  tf: TF;
  ms: number;
  t: number[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  v: number[];
  sp: number[];
}

export type Dir = 1 | -1;

export interface Setup {
  strategy: string;
  dir: Dir;
  /** limit: wait for price to come to entry; market: enter at the next candle's open. */
  type: "limit" | "market";
  entry: number;
  sl: number;
  tp1: number;
  tp2: number;
  tp3: number | null;
  /** Price where the setup was confirmed (for the late-entry check of market entries). */
  trigger: number;
  /** Candles a limit order may wait before it is dropped. */
  expiryBars: number;
  reasons: string[];
}

export interface Vote {
  dir: -1 | 0 | 1;
  reason?: string;
}

export interface NewsEvent {
  name: string;
  impact: "low" | "medium" | "high";
  at: number;
}

export interface RiskSettings {
  min_rr: number;
  max_signals_per_day: number;
  atr_period: number;
  sl_atr_min: number;
  sl_atr_max: number;
  max_spread_points: number | null;
  late_entry_atr: number;
  stale_data_seconds: number;
}

export interface EngineSettings {
  consensus: { mode: "strict" | "weighted" | "min"; min_agree: number };
  risk: RiskSettings;
  news: { mode: "adaptive" | "protection" | "both"; impacts: ("low" | "medium" | "high")[]; before_minutes: number; after_minutes: number };
  sessions: { list: { key: string; name: string; tz: string; start: string; end: string }[] };
  market_hours: { tz: string; open_day: number; open_time: string; close_day: number; close_time: string; break_start: string; break_end: string };
}

export type Params = Record<string, number | boolean | string>;
