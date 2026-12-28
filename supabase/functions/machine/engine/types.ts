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
  /** Forex Factory currency/country code (USD is the primary gold driver). */
  country?: string;
  impact: "low" | "medium" | "high";
  at: number;
  /** exact or a date-only/tentative clock; non-exact events block the whole UTC day. */
  timeMode?: string;
}

export interface RiskSettings {
  min_rr: number;
  /** null or 0: no limit on the number of signals a day. */
  max_signals_per_day: number | null;
  atr_period: number;
  sl_atr_min: number;
  sl_atr_max: number;
  max_spread_points: number | null;
  late_entry_atr: number;
  stale_data_seconds: number;
  /** Stop new trades for the rest of the trading day after this loss in R (null: off). Rulebook: candidate 2R. */
  daily_loss_r?: number | null;
  /** Stop new trades for the rest of the week after this loss in R (null: off). Candidate 5R. */
  weekly_loss_r?: number | null;
  /** Pause for the rest of the trading day after this many losses in a row (null: off). Candidate 3. */
  max_consecutive_losses?: number | null;
  /** "off" (default): every strategy trades on its own. "one_direction": a new setup is refused while an order or a
   *  trade of any strategy points the other way, so members never hold a BUY and a SELL at the same time.
   *  "with_h4": as "one_direction", and every setup must also follow the H4 (context) structure trend. */
  direction_rule?: "off" | "one_direction" | "with_h4";
  /** Refuse a setup when the entry cost (spread + slippage) is more than this share of its risk, e.g. 0.1 = 10%.
   *  null or 0: off. Small M5 stops in quiet years lose most of their edge to the spread. */
  max_cost_r?: number | null;
  /** Shaki-admin (live signals only): "auto" sends every signal; "doubtful" and "all" ask the admins first. */
  review_mode?: "auto" | "doubtful" | "all";
  /** Minutes the admins have to answer before a doubtful signal is dropped. */
  review_minutes?: number;
  /** Strategies whose signals always need the admins' answer in "doubtful" mode. */
  review_strategies?: string[];
}

/** How trades are managed: every value comes from Admin → Controls → Trade management (or a job's own values). */
export interface TradeSettings {
  /** TP1 distance in R (multiples of the risk). */
  tp1_r: number;
  /** "liquidity": TP2/TP3 at the nearest liquidity; "fixed": TP2/TP3 at fixed R;
   *  "capped": TP2/TP3 at fixed R, but never beyond the nearest liquidity (rulebook Section 15). */
  tp_mode: "liquidity" | "fixed" | "capped";
  tp2_r: number;
  /** null or 0: no TP3. */
  tp3_r: number | null;
  /** Liquidity targets closer than this (in R) are skipped. */
  tp_min_r: number;
  /** Percent of the position closed at TP1 and at TP2; the rest closes at TP3 (or at TP2 without TP3). */
  tp1_close_pct: number;
  tp2_close_pct: number;
  /** Move the stop to entry after this target, or ("r") once price has gone breakeven_r in profit. */
  breakeven: "tp1" | "tp2" | "r" | "never";
  /** Profit to lock when moving the stop (in R, 0 = exactly entry). */
  breakeven_lock_r: number;
  /** With breakeven "r": the profit in R that moves the stop. */
  breakeven_r?: number;
  /** Trailing stop after TP1: by ATR (trail_atr × ATR from the close) or behind the last confirmed swing. */
  trail?: "none" | "atr" | "swing";
  trail_atr?: number;
  max_hold_intraday_hours: number;
  max_hold_swing_hours: number;
  /** Lowest spread assumed for fills (USD), when the data has none or less. */
  min_spread: number;
  /** Slippage on market fills and stops (USD). */
  slippage: number;
  /** Commission per ounce for the whole trade (USD), e.g. 7 USD per 100-oz lot = 0.07. */
  commission: number;
}

export const DEFAULT_TRADE: TradeSettings = {
  tp1_r: 1, tp_mode: "liquidity", tp2_r: 2, tp3_r: 3, tp_min_r: 0.3, tp1_close_pct: 33, tp2_close_pct: 33,
  breakeven: "tp1", breakeven_lock_r: 0, breakeven_r: 1, trail: "none", trail_atr: 2, max_hold_intraday_hours: 24, max_hold_swing_hours: 120, min_spread: 0.15, slippage: 0.03, commission: 0,
};

export interface EngineSettings {
  trade: TradeSettings;
  consensus: { mode: "strict" | "weighted" | "min"; min_agree: number };
  risk: RiskSettings;
  news: { mode: "adaptive" | "protection" | "both"; impacts: ("low" | "medium" | "high")[]; before_minutes: number; after_minutes: number };
  sessions: { list: { key: string; name: string; tz: string; start: string; end: string }[] };
  market_hours: { tz: string; open_day: number; open_time: string; close_day: number; close_time: string; break_start: string; break_end: string };
}

export type Params = Record<string, number | boolean | string>;
