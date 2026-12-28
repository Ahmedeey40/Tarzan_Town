// BTCUSD Day Trade and Scalp: one evaluation used by the live scanner and by the backtester (lib/btc_backtest.ts).
// Day Trade: H4 context, H1 setup, M15 entry. Scalp: H1 context (history only), M15 bias, M5 entry. They share no confirmation.
import { analyse, closedIndex, knownSwings } from "../engine/analysis.ts";
import type { Candles } from "../engine/types.ts";
import { evaluateDayTrade, evaluateScalp, type Check } from "./btc_rules.ts";

export type SetupKind = "day_trade" | "scalp";
export type BtcSetup = { kind: SetupKind; tf: "M15" | "M5"; direction: "buy" | "sell"; entry: number; sl: number; tp: number; risk: number; rr: number; candle: string; checks: Check[] };
export const BTC_FRAMES: Record<SetupKind, { entry: "M15" | "M5"; setup: "H1" | "M15"; context: "H4" | "H1" }> = {
  day_trade: { entry: "M15", setup: "H1", context: "H4" },
  scalp: { entry: "M5", setup: "M15", context: "H1" },
};
/** Closed candles needed before a setup can be judged (entry, setup, context). */
export const BTC_MIN_HISTORY: Record<SetupKind, { entry: number; setup: number; context: number }> = {
  day_trade: { entry: 60, setup: 50, context: 20 },
  scalp: { entry: 80, setup: 60, context: 40 },
};

/**
 * Judge the last candle of `entry` (it must be closed). `setup` and `context` may hold later candles:
 * only those closed by the end of that entry candle are used. Returns null when history is too short.
 */
export function evaluateBtcSetup(entry: Candles, setup: Candles, context: Candles, params: Record<string, unknown>, atrPeriod: number, kind: SetupKind): { checks: Check[]; setup: BtcSetup | null } | null {
  const i = entry.t.length - 1;
  const s = closedIndex(entry, setup)[i], x = closedIndex(entry, context)[i];
  const minimum = BTC_MIN_HISTORY[kind];
  if (i < minimum.entry || s < minimum.setup || x < minimum.context) return null;
  const E = analyse(entry, atrPeriod), S = analyse(setup, atrPeriod), C = analyse(context, atrPeriod);
  const atr = E.atr[i], bar = { o: entry.o[i], h: entry.h[i], l: entry.l[i], c: entry.c[i] };
  const highs = knownSwings(E.highs, i - 1, 20).map((v) => v.price), lows = knownSwings(E.lows, i - 1, 20).map((v) => v.price);
  const above = highs.filter((v) => v > bar.c).sort((a, b) => a - b)[0];
  const below = lows.filter((v) => v < bar.c).sort((a, b) => b - a)[0];
  let evaluated;
  if (kind === "day_trade") {
    const h4Trend = C.st.trend[x] as number, h1Trend = S.st.trend[s] as number;
    const event = E.st.events.filter((e) => e.i < i && e.i >= i - 12).at(-1);
    const dir = h4Trend === h1Trend ? h4Trend : 0;
    let extreme: number | undefined;
    if (event && dir !== 0 && event.dir === dir) {
      const from = Math.max(event.i + 1, i - 8);
      extreme = dir === 1 ? Math.min(...entry.l.slice(from, i + 1)) : Math.max(...entry.h.slice(from, i + 1));
    }
    evaluated = evaluateDayTrade({ h4Trend, h1Trend, bar, atr, breakout: event, extreme, opposing: dir === 1 ? above : below }, params);
  } else {
    const trend = S.st.trend[s] as number;
    const swept = trend === 1 ? lows.filter((v) => bar.l < v) : trend === -1 ? highs.filter((v) => bar.h > v) : [];
    // Prefer a swept level that this candle also reclaimed.
    const sweptLevel = swept.find((v) => trend * (bar.c - v) > 0) ?? swept[0];
    evaluated = evaluateScalp({ m15Trend: trend, bar, atr, sweptLevel, opposing: trend === 1 ? above : below }, params);
  }
  const { checks, levels } = evaluated;
  if (!levels) return { checks, setup: null };
  return { checks, setup: { kind, tf: entry.tf as "M15" | "M5", ...levels, candle: new Date(entry.t[i]).toISOString(), checks } };
}
