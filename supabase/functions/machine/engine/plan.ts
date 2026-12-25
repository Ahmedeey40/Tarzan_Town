// How a backtest is split: history to load before each segment (warm-up) and the size of each segment.
import { LADDER, TF_MS, type TF } from "./types.ts";

/** Candles of history each role needs before the first decision. Weekends are added on top (x1.5). */
const WARM_BARS = { entry: 600, setup: 300, context: 200 };
const DAY = 86_400_000;

export function warmupMs(tf: TF, role: keyof typeof WARM_BARS) {
  const days = Math.ceil(WARM_BARS[role] * TF_MS[tf] * 1.5 / DAY + 2);
  // The context timeframe also gives the previous week and month levels: always load more than two months.
  return Math.max(days, role === "context" ? 70 : 0) * DAY;
}

/** Days of entry candles per segment: about 2,000 candles, small enough for one short function run. */
export const SEGMENT_DAYS: Record<TF, number> = { M1: 2, M5: 7, M15: 21, M30: 31, H1: 60, H4: 180, D1: 365 };

export function frameSet(entry: TF) {
  return { entry, setup: LADDER[entry].setup, context: LADDER[entry].context };
}

/** Longest hold before a trade is closed at market: one trading day for intraday entries, a week above. */
export const MAX_HOLD_HOURS: Record<TF, number> = { M1: 8, M5: 24, M15: 24, M30: 48, H1: 120, H4: 240, D1: 480 };
