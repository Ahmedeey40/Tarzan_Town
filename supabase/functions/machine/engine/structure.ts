// Market structure on closed candles, with no look-ahead: a swing point only counts from the candle that confirms it.
import type { Candles, Dir } from "./types.ts";

export interface Swing {
  /** Candle of the swing point. */
  k: number;
  price: number;
  /** First candle at whose close the swing is known (k + right). */
  conf: number;
}

/** Fractal swings: higher than `left` candles before (strictly) and not lower than `right` candles after. */
export function swings(c: Candles, left: number, right: number) {
  const highs: Swing[] = [];
  const lows: Swing[] = [];
  for (let k = left; k + right < c.t.length; k++) {
    let high = true;
    let low = true;
    for (let j = 1; j <= left && (high || low); j++) {
      if (c.h[k - j] >= c.h[k]) high = false;
      if (c.l[k - j] <= c.l[k]) low = false;
    }
    for (let j = 1; j <= right && (high || low); j++) {
      if (c.h[k + j] > c.h[k]) high = false;
      if (c.l[k + j] < c.l[k]) low = false;
    }
    if (high) highs.push({ k, price: c.h[k], conf: k + right });
    if (low) lows.push({ k, price: c.l[k], conf: k + right });
  }
  return { highs, lows };
}

export interface StructEvent {
  i: number;
  dir: Dir;
  /** BOS continues the trend; CHOCH (change of character) reverses it. */
  kind: "BOS" | "CHOCH";
  /** The swing level that was broken by a close. */
  level: number;
  swingK: number;
  /** Lowest low (bullish) or highest high (bearish) of the leg that led to the break. */
  extreme: number;
  extremeK: number;
}

export interface Structure {
  /** Trend after candle i: 1 up, -1 down, 0 unknown. */
  trend: Int8Array;
  events: StructEvent[];
  eventAt: (StructEvent | undefined)[];
  /** Index into highs/lows of the latest swing known at candle i (-1 if none). */
  lastHigh: Int32Array;
  lastLow: Int32Array;
}

export function structure(c: Candles, sw: { highs: Swing[]; lows: Swing[] }): Structure {
  const n = c.t.length;
  const trend = new Int8Array(n);
  const lastHigh = new Int32Array(n).fill(-1);
  const lastLow = new Int32Array(n).fill(-1);
  const eventAt: (StructEvent | undefined)[] = new Array(n);
  const events: StructEvent[] = [];
  let hi = -1;
  let lo = -1;
  let highBroken = true;
  let lowBroken = true;
  let current = 0;
  for (let i = 0; i < n; i++) {
    while (hi + 1 < sw.highs.length && sw.highs[hi + 1].conf <= i) {
      hi++;
      highBroken = false;
    }
    while (lo + 1 < sw.lows.length && sw.lows[lo + 1].conf <= i) {
      lo++;
      lowBroken = false;
    }
    if (hi >= 0 && !highBroken && c.c[i] > sw.highs[hi].price) {
      highBroken = true;
      let extremeK = sw.highs[hi].k;
      for (let j = sw.highs[hi].k; j <= i; j++) if (c.l[j] < c.l[extremeK]) extremeK = j;
      const event: StructEvent = { i, dir: 1, kind: current === -1 ? "CHOCH" : "BOS", level: sw.highs[hi].price, swingK: sw.highs[hi].k, extreme: c.l[extremeK], extremeK };
      events.push(event);
      eventAt[i] = event;
      current = 1;
    } else if (lo >= 0 && !lowBroken && c.c[i] < sw.lows[lo].price) {
      lowBroken = true;
      let extremeK = sw.lows[lo].k;
      for (let j = sw.lows[lo].k; j <= i; j++) if (c.h[j] > c.h[extremeK]) extremeK = j;
      const event: StructEvent = { i, dir: -1, kind: current === 1 ? "CHOCH" : "BOS", level: sw.lows[lo].price, swingK: sw.lows[lo].k, extreme: c.h[extremeK], extremeK };
      events.push(event);
      eventAt[i] = event;
      current = -1;
    }
    trend[i] = current;
    lastHigh[i] = hi;
    lastLow[i] = lo;
  }
  return { trend, events, eventAt, lastHigh, lastLow };
}

export interface Gap {
  /** Candle that completed the gap (the third candle). */
  i: number;
  dir: Dir;
  top: number;
  bottom: number;
}

/** Fair value gaps: candle i-2 and candle i do not overlap. */
export function fairValueGaps(c: Candles, atr: number[], minAtr: number): Gap[] {
  const out: Gap[] = [];
  for (let i = 2; i < c.t.length; i++) {
    const size = Number.isNaN(atr[i]) ? 0 : minAtr * atr[i];
    if (c.l[i] > c.h[i - 2] && c.l[i] - c.h[i - 2] >= size) out.push({ i, dir: 1, top: c.l[i], bottom: c.h[i - 2] });
    else if (c.h[i] < c.l[i - 2] && c.l[i - 2] - c.h[i] >= size) out.push({ i, dir: -1, top: c.l[i - 2], bottom: c.h[i] });
  }
  return out;
}

/** The order block of a structure break: the last opposite candle at or just before the start of the leg. */
export function orderBlock(c: Candles, event: StructEvent): { k: number; top: number; bottom: number } | null {
  for (let j = event.extremeK; j >= Math.max(0, event.extremeK - 5); j--) {
    const opposite = event.dir === 1 ? c.c[j] < c.o[j] : c.c[j] > c.o[j];
    if (opposite) return { k: j, top: c.h[j], bottom: c.l[j] };
  }
  return null;
}

// ---- candle patterns (on candle i, closed) ----
const body = (c: Candles, i: number) => Math.abs(c.c[i] - c.o[i]);

export function engulfing(c: Candles, i: number): -1 | 0 | 1 {
  if (i < 1) return 0;
  if (c.c[i] > c.o[i] && c.c[i - 1] < c.o[i - 1] && c.c[i] >= c.o[i - 1] && c.o[i] <= c.c[i - 1] && body(c, i) > body(c, i - 1)) return 1;
  if (c.c[i] < c.o[i] && c.c[i - 1] > c.o[i - 1] && c.c[i] <= c.o[i - 1] && c.o[i] >= c.c[i - 1] && body(c, i) > body(c, i - 1)) return -1;
  return 0;
}

export function pinBar(c: Candles, i: number): -1 | 0 | 1 {
  const range = c.h[i] - c.l[i];
  if (range <= 0) return 0;
  const lower = Math.min(c.o[i], c.c[i]) - c.l[i];
  const upper = c.h[i] - Math.max(c.o[i], c.c[i]);
  const size = Math.max(body(c, i), range * 0.05);
  if (lower >= 2 * size && lower >= 0.6 * range && c.c[i] >= c.l[i] + 0.6 * range) return 1;
  if (upper >= 2 * size && upper >= 0.6 * range && c.c[i] <= c.h[i] - 0.6 * range) return -1;
  return 0;
}

/** Candle i closes beyond the range of a mother candle (i-2) that contains candle i-1. */
export function insideBreak(c: Candles, i: number): -1 | 0 | 1 {
  if (i < 2) return 0;
  if (!(c.h[i - 1] <= c.h[i - 2] && c.l[i - 1] >= c.l[i - 2])) return 0;
  if (c.c[i] > c.h[i - 2]) return 1;
  if (c.c[i] < c.l[i - 2]) return -1;
  return 0;
}

/** Candle i covers the whole range of candle i-1 and closes in its top (or bottom) quarter. */
export function outsideBar(c: Candles, i: number): -1 | 0 | 1 {
  if (i < 1) return 0;
  if (!(c.h[i] > c.h[i - 1] && c.l[i] < c.l[i - 1])) return 0;
  const range = c.h[i] - c.l[i];
  if (c.c[i] >= c.h[i] - 0.25 * range) return 1;
  if (c.c[i] <= c.l[i] + 0.25 * range) return -1;
  return 0;
}

export function pattern(c: Candles, i: number): { dir: -1 | 0 | 1; name: string } {
  const e = engulfing(c, i);
  if (e) return { dir: e, name: "engulfing" };
  const p = pinBar(c, i);
  if (p) return { dir: p, name: "pin bar" };
  const b = insideBreak(c, i);
  if (b) return { dir: b, name: "inside-bar break" };
  const x = outsideBar(c, i);
  if (x) return { dir: x, name: "outside bar" };
  return { dir: 0, name: "" };
}

// ---- support and resistance ----
export interface Level {
  price: number;
  touches: number;
}

/** Group swing prices that lie within `tolerance` of each other. */
export function clusterLevels(prices: number[], tolerance: number, minTouches: number): Level[] {
  const sorted = [...prices].sort((a, b) => a - b);
  const out: Level[] = [];
  let group: number[] = [];
  const flush = () => {
    if (group.length >= minTouches) out.push({ price: group.reduce((a, b) => a + b, 0) / group.length, touches: group.length });
    group = [];
  };
  for (const price of sorted) {
    if (group.length && price - group[0] > tolerance) flush();
    group.push(price);
  }
  flush();
  return out;
}
