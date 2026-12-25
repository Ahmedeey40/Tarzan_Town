// Trade simulation on bid candles, conservative by design:
// - buys fill at ask (bid + spread), exits on bid; sells the other way round;
// - limit orders fill only when price trades through the entry; a market order fills at the next open;
// - when the stop and a target are both inside one candle, the stop counts first;
// - on the candle that fills the order only the stop is checked;
// - after TP1 the stop moves to entry (configurable).
import type { Dir } from "./types.ts";

export interface Position {
  id: string;
  stream: string;
  strategies: string[];
  dir: Dir;
  type: "limit" | "market";
  entry: number;
  sl0: number;
  sl: number;
  tp1: number;
  tp2: number;
  tp3: number | null;
  trigger: number;
  status: "pending" | "open";
  createdAt: number;
  expiresAt: number;
  filledAt: number | null;
  fill: number;
  /** Portion still open (1 = all). */
  left: number;
  hits: number;
  realized: number;
  lastT: number;
  session: string;
  reasons: string[];
  timeframe: string;
  /** Share closed at each target (sums to 1). */
  shares: number[];
  /** Target index (1 = TP1, 2 = TP2) after which the stop moves to entry; 0 = never. */
  beAfter: number;
  beLockR: number;
  /** Move the stop to entry once price has gone this many R in profit (0 = off). */
  beAtR?: number;
  /** Trailing stop after TP1 (managed by the backtester, which knows ATR and swings). */
  trail?: "none" | "atr" | "swing";
  trailAtr?: number;
  /** The stop and the next target were both inside one candle: counted as the stop (conservative), marked here. */
  ambiguous?: boolean;
}

export interface Closed {
  position: Position;
  closedAt: number;
  outcome: "tp1" | "tp2" | "tp3" | "sl" | "breakeven" | "time" | "open" | "invalidated";
  r: number;
  note: string;
}

export interface Costs {
  /** Fixed spread in price units, or null to use each candle's spread (with `minSpread` as the floor). */
  spread: number | null;
  minSpread: number;
  slippage: number;
  /** Commission per ounce for the whole trade (USD), charged when the order fills. */
  commission?: number;
}

export interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  sp: number;
}

/** Shares closed at TP1, TP2 (and TP3) from the percentages in the settings. */
export function shares(tp1Pct: number, tp2Pct: number, hasTp3: boolean): number[] {
  const a = Math.min(Math.max(tp1Pct, 0), 100) / 100;
  if (!hasTp3) return [a, 1 - a];
  const b = Math.min(Math.max(tp2Pct, 0), 100 - a * 100) / 100;
  return [a, b, 1 - a - b];
}

export function spreadOf(bar: Bar, costs: Costs) {
  return costs.spread !== null ? costs.spread : Math.max(bar.sp || 0, costs.minSpread);
}

function finish(p: Position, at: number, outcome: Closed["outcome"], note: string): Closed {
  return { position: p, closedAt: at, outcome, r: Math.round(p.realized * 1000) / 1000, note };
}

/**
 * Move one position through one candle. Returns a closed trade, "drop" (order cancelled before it filled), or null.
 * `lateLimit`: the largest gap between the setup trigger and a market fill (price units).
 */
export function step(p: Position, bar: Bar, ms: number, costs: Costs, lateLimit: number): Closed | "drop" | null {
  const spread = spreadOf(bar, costs);
  const d = p.dir;
  // Prices on the side that closes the trade: bid for buys, ask for sells.
  const exitHigh = d === 1 ? bar.h : bar.h + spread;
  const exitLow = d === 1 ? bar.l : bar.l + spread;
  const exitOpen = d === 1 ? bar.o : bar.o + spread;
  const exitClose = d === 1 ? bar.c : bar.c + spread;
  p.lastT = bar.t;
  let filledNow = false;
  if (p.status === "pending") {
    if (bar.t >= p.expiresAt) return "drop";
    if (p.type === "market") {
      const fill = (d === 1 ? bar.o + spread : bar.o) + d * costs.slippage;
      if (Math.abs(fill - p.trigger) > lateLimit) return "drop";
      if (d * (fill - p.sl) <= 0) return "drop";
      p.fill = fill;
    } else {
      // Entry side: ask for buys, bid for sells. The setup is void if the stop trades before the entry.
      const entryLow = d === 1 ? bar.l + spread : bar.l;
      const entryHigh = d === 1 ? bar.h + spread : bar.h;
      const reached = d === 1 ? entryLow <= p.entry : entryHigh >= p.entry;
      if (!reached) {
        const stopFirst = d === 1 ? exitLow <= p.sl : exitHigh >= p.sl;
        return stopFirst ? "drop" : null;
      }
      const opensBeyond = d === 1 ? (bar.o + spread) < p.entry : bar.o > p.entry;
      p.fill = opensBeyond ? (d === 1 ? bar.o + spread : bar.o) : p.entry;
    }
    p.status = "open";
    p.filledAt = bar.t;
    filledNow = true;
  }
  const risk = d * (p.fill - p.sl0);
  if (!(risk > 0)) return "drop";
  if (filledNow && costs.commission) p.realized -= costs.commission / risk;
  const book = (price: number, share: number) => {
    p.realized += (share * d * (price - p.fill)) / risk;
    p.left -= share;
  };
  const levels = p.tp3 !== null ? [p.tp1, p.tp2, p.tp3] : [p.tp1, p.tp2];
  // Stop first (a gap through the stop exits at the open, worse than the stop).
  const stopHit = d === 1 ? exitLow <= p.sl : exitHigh >= p.sl;
  if (stopHit) {
    const next = levels[p.hits];
    if (!filledNow && next !== undefined && (d === 1 ? exitHigh >= next : exitLow <= next)) p.ambiguous = true;
    const gapped = d === 1 ? exitOpen < p.sl : exitOpen > p.sl;
    const price = (gapped ? exitOpen : p.sl) - d * costs.slippage;
    book(price, p.left);
    const outcome = p.hits === 0 ? "sl" : (["tp1", "tp2", "tp3"][p.hits - 1] as Closed["outcome"]);
    return finish(p, bar.t + ms, p.hits === 0 ? "sl" : outcome, p.hits === 0 ? "stopped out" : "stopped at break-even after targets");
  }
  if (filledNow) return null;
  const share = p.shares;
  while (p.hits < levels.length) {
    const level = levels[p.hits];
    const reached = d === 1 ? exitHigh >= level : exitLow <= level;
    if (!reached) break;
    book(level, share[p.hits] ?? 0);
    p.hits++;
    if (p.beAfter > 0 && p.hits === p.beAfter) p.sl = p.fill + d * p.beLockR * risk;
  }
  if (p.beAtR && p.beAtR > 0 && d * (p.sl - p.fill) < 0 && (d === 1 ? exitHigh : exitLow) * d >= (p.fill + d * p.beAtR * risk) * d) {
    p.sl = p.fill + d * p.beLockR * risk;
  }
  if (p.hits === levels.length || p.left <= 1e-9) {
    return finish(p, bar.t + ms, (["tp1", "tp2", "tp3"][p.hits - 1]) as Closed["outcome"], "all targets reached");
  }
  void exitClose;
  return null;
}

/** Close what is left at the candle's close (time limit, weekend, or end of data). */
export function closeNow(p: Position, bar: Bar, ms: number, costs: Costs, outcome: Closed["outcome"], note: string): Closed {
  const spread = spreadOf(bar, costs);
  const price = p.dir === 1 ? bar.c : bar.c + spread;
  if (p.status === "open" && p.left > 0) {
    const risk = p.dir * (p.fill - p.sl0);
    p.realized += (p.left * p.dir * (price - p.fill)) / risk;
    p.left = 0;
  }
  const label = p.hits > 0 ? (["tp1", "tp2", "tp3"][p.hits - 1] as Closed["outcome"]) : outcome;
  return finish(p, bar.t + ms, label, note);
}
