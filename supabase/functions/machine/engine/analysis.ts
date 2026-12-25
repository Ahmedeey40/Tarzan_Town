// Everything the strategies read about one timeframe, computed once per run.
import { atr, ema, macdHist, rsi } from "./indicators.ts";
import { fairValueGaps, structure, swings, type Gap, type Structure, type Swing } from "./structure.ts";
import type { Candles } from "./types.ts";

export interface Analysis {
  c: Candles;
  atr: number[];
  ema20: number[];
  ema50: number[];
  rsi: number[];
  macd: number[];
  highs: Swing[];
  lows: Swing[];
  st: Structure;
  gaps: Gap[];
  /** Index of the first gap completed at or after candle i (for quick lookups). */
  gapFrom: Int32Array;
}

export function analyse(c: Candles, atrPeriod = 14, swingSize = 2, fvgMinAtr = 0.1): Analysis {
  const a = atr(c, atrPeriod);
  const sw = swings(c, swingSize, swingSize);
  const gaps = fairValueGaps(c, a, fvgMinAtr);
  const gapFrom = new Int32Array(c.t.length + 1);
  let g = gaps.length;
  for (let i = c.t.length; i >= 0; i--) {
    while (g > 0 && gaps[g - 1].i >= i) g--;
    gapFrom[i] = g;
  }
  return {
    c, atr: a, ema20: ema(c.c, 20), ema50: ema(c.c, 50), rsi: rsi(c.c, 14), macd: macdHist(c.c),
    highs: sw.highs, lows: sw.lows, st: structure(c, sw), gaps, gapFrom,
  };
}

/** For each candle of `entry`, the index of the last candle of `higher` that is closed by then (-1 if none). */
export function closedIndex(entry: Candles, higher: Candles): Int32Array {
  const out = new Int32Array(entry.t.length).fill(-1);
  let j = -1;
  for (let i = 0; i < entry.t.length; i++) {
    const now = entry.t[i] + entry.ms;
    while (j + 1 < higher.t.length && higher.t[j + 1] + higher.ms <= now) j++;
    out[i] = j;
  }
  return out;
}

/** Swings of an analysis known at candle i, newest first, at most `limit`. */
export function knownSwings(list: Swing[], i: number, limit: number): Swing[] {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].conf <= i) lo = mid + 1;
    else hi = mid;
  }
  const out: Swing[] = [];
  for (let k = lo - 1; k >= 0 && out.length < limit; k--) out.push(list[k]);
  return out;
}
