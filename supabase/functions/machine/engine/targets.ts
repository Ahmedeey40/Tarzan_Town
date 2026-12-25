// Liquidity targets: unbroken swing points, the previous day's high/low and the Asian range.
import type { Analysis } from "./analysis.ts";
import { knownSwings } from "./analysis.ts";
import type { Ctx } from "./context.ts";
import type { Dir } from "./types.ts";

function unbrokenSwings(a: Analysis, i: number, dir: Dir, limit: number): number[] {
  if (i < 0) return [];
  const list = knownSwings(dir === 1 ? a.highs : a.lows, i, limit);
  const out: number[] = [];
  for (const swing of list) {
    let broken = false;
    for (let j = swing.k + 1; j <= i && !broken; j++) broken = dir === 1 ? a.c.h[j] > swing.price : a.c.l[j] < swing.price;
    if (!broken) out.push(swing.price);
  }
  return out;
}

/** Liquidity beyond `from` in direction dir, nearest first, merged when closer than `merge`. */
export function liquidity(ctx: Ctx, dir: Dir, from: number, merge: number): number[] {
  const prices = [
    ...unbrokenSwings(ctx.E, ctx.i, dir, 30),
    ...unbrokenSwings(ctx.S, ctx.s, dir, 20),
    ...unbrokenSwings(ctx.C, ctx.cx, dir, 10),
    dir === 1 ? ctx.day.pdh : ctx.day.pdl,
    dir === 1 ? ctx.day.pwh : ctx.day.pwl,
    dir === 1 ? ctx.day.pmh : ctx.day.pml,
    ctx.day.asiaDone ? (dir === 1 ? ctx.day.asiaHigh : ctx.day.asiaLow) : NaN,
  ].filter((price) => Number.isFinite(price) && (dir === 1 ? price > from : price < from));
  prices.sort((a, b) => (dir === 1 ? a - b : b - a));
  const out: number[] = [];
  for (const price of prices) if (!out.length || Math.abs(price - out[out.length - 1]) > merge) out.push(price);
  return out;
}

/** TP1 at 1R (configurable), TP2 at the nearest liquidity at least `minR` away, TP3 at the next one. */
export function targets(ctx: Ctx, dir: Dir, entry: number, sl: number, tp1R = ctx.settings.trade.tp1_r, minR = ctx.settings.trade.tp_min_r) {
  const risk = Math.abs(entry - sl);
  const atr = ctx.E.atr[ctx.i];
  const pools = liquidity(ctx, dir, entry + dir * risk * minR, Number.isFinite(atr) ? 0.2 * atr : 0);
  return { tp1: entry + dir * risk * tp1R, tp2: pools[0] ?? NaN, tp3: pools[1] ?? null };
}

/** Middle of the setup timeframe's dealing range (last known swing high and low): above = premium, below = discount. */
export function equilibrium(ctx: Ctx): number {
  if (ctx.s < 0) return NaN;
  const hi = ctx.S.st.lastHigh[ctx.s];
  const lo = ctx.S.st.lastLow[ctx.s];
  if (hi < 0 || lo < 0) return NaN;
  return (ctx.S.highs[hi].price + ctx.S.lows[lo].price) / 2;
}
