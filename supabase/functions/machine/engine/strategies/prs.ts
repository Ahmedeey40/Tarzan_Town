// PRS — Premium / Discount Range Structure, Machine 2's research model (docs/machine/strategy-prs.md).
// No indicator: decisions use candle highs, lows and closes only (dealing-range middles, breaks of recent highs/lows).
// Buy (sell is the mirror), closed candles only:
//  1. D1 close in the premium half of the last 20 D1 candles' range and H4 close in the premium half of the last 50.
//  2. Within the last 10 entry candles price reached the middle of the 20-candle range (pullback into discount) while
//     every one of them closed above the middle of the 50-candle range (larger structure held).
//  3. Close above the last 3 candles' highest high and the 20-candle middle; first break only.
//  4. Stop below the pullback low - 0.1 x ATR; one target (SCALP M30 2R, NORMAL H1 3R); PRS-B also needs room.
import type { Analysis } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import type { FixedSetup } from "../trade.ts";
import type { Dir, Params, Vote } from "../types.ts";
import { atrE, bool, finite, fmt, num, type Strategy } from "./common.ts";
import { nearestLiquidity } from "./tsc.ts";

export const PRS_VERSION = "PRS-1";

/** Middle of the high-low range of the `n` candles ending at k (NaN without enough history). */
export function rangeMiddle(a: Analysis, k: number, n: number): number {
  if (k < n - 1) return NaN;
  let hi = -Infinity, lo = Infinity;
  for (let j = k - n + 1; j <= k; j++) { if (a.c.h[j] > hi) hi = a.c.h[j]; if (a.c.l[j] < lo) lo = a.c.l[j]; }
  return (hi + lo) / 2;
}

/** +1 when the close at k is in the premium half of its n-candle range, -1 in the discount half, 0 unknown. */
export function rangeFlow(a: Analysis, k: number, n: number): -1 | 0 | 1 {
  const mid = rangeMiddle(a, k, n);
  if (!finite(mid)) return 0;
  const close = a.c.c[k];
  return close > mid ? 1 : close < mid ? -1 : 0;
}

export const prsClassification = (tf: string): "SCALP" | "NORMAL" | null => (tf === "M30" ? "SCALP" : tf === "H1" ? "NORMAL" : null);

export const prs: Strategy = {
  key: "prs",
  primary: true,
  defaults: { look: 10, brk: 3, sl_buffer_atr: 0.1, rr_scalp: 2, rr_normal: 3, room: false, d1_range: 20, h4_range: 50, small_range: 20, large_range: 50 },
  vote(ctx: Ctx, p: Params): Vote {
    if (ctx.s < 0 || ctx.cx < 0) return { dir: 0 };
    const s = rangeFlow(ctx.S, ctx.s, num(p ?? {}, "h4_range") || 50);
    return s !== 0 && s === rangeFlow(ctx.C, ctx.cx, num(p ?? {}, "d1_range") || 20) ? { dir: s } : { dir: 0 };
  },
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    const kind = prsClassification(ctx.E.c.tf);
    if (!kind || ctx.s < 0 || ctx.cx < 0) return null;
    // 1. order flow from the D1 and H4 ranges
    const dir = rangeFlow(ctx.S, ctx.s, num(p, "h4_range")) as Dir | 0;
    if (!dir || rangeFlow(ctx.C, ctx.cx, num(p, "d1_range")) !== dir) return null;
    const E = ctx.E, c = E.c, i = ctx.i;
    const look = num(p, "look"), brk = num(p, "brk"), small = num(p, "small_range"), large = num(p, "large_range");
    if (i < look + large + brk) return null;
    // 2. pullback into the discount (premium) of the recent range, larger structure held
    let touched = false, extreme = dir === 1 ? Infinity : -Infinity;
    for (let j = i - look; j < i; j++) {
      const midS = rangeMiddle(E, j, small), midL = rangeMiddle(E, j, large);
      if (dir === 1 ? c.l[j] <= midS : c.h[j] >= midS) touched = true;
      if (dir === 1 ? !(c.c[j] > midL) : !(c.c[j] < midL)) return null;
      extreme = dir === 1 ? Math.min(extreme, c.l[j]) : Math.max(extreme, c.h[j]);
    }
    if (!touched) return null;
    // 3. first break of the last `brk` candles, back beyond the recent-range middle
    let ref = dir === 1 ? -Infinity : Infinity, before = dir === 1 ? -Infinity : Infinity;
    for (let j = i - brk; j < i; j++) ref = dir === 1 ? Math.max(ref, c.h[j]) : Math.min(ref, c.l[j]);
    for (let j = i - brk - 1; j < i - 1; j++) before = dir === 1 ? Math.max(before, c.h[j]) : Math.min(before, c.l[j]);
    const close = c.c[i], midNow = rangeMiddle(E, i, small);
    if (!(dir === 1 ? close > ref && close > midNow : close < ref && close < midNow)) return null;
    if (dir === 1 ? c.c[i - 1] > before : c.c[i - 1] < before) return null;
    // 4. stop, target, optional room
    const atr = atrE(ctx);
    if (!finite(atr)) return null;
    extreme = dir === 1 ? Math.min(extreme, c.l[i]) : Math.max(extreme, c.h[i]);
    const sl = extreme - dir * num(p, "sl_buffer_atr") * atr;
    const risk = dir * (close - sl);
    if (!(risk > 0)) return null;
    const rr = num(p, kind === "SCALP" ? "rr_scalp" : "rr_normal");
    let roomText = "";
    if (bool(p, "room")) {
      const liq = nearestLiquidity(ctx, dir, close);
      const room = Number.isFinite(liq) ? dir * (liq - close) / risk : Infinity;
      if (room < rr) return null;
      roomText = Number.isFinite(liq) ? `room to liquidity ${fmt(liq)}: ${room.toFixed(1)}R` : "no major liquidity in the way";
    }
    const target = close + dir * rr * risk;
    return {
      strategy: "prs", dir, type: "market", entry: close, sl, tp1: target, tp2: target, tp3: null, trigger: close, expiryBars: 1, fixedRR: rr,
      reasons: [
        `${PRS_VERSION} ${kind}: ${dir === 1 ? "premium" : "discount"} half of the D1 and H4 ranges (${dir === 1 ? "bullish" : "bearish"} order flow)`,
        `pullback into the ${dir === 1 ? "discount" : "premium"} of the ${c.tf} range, larger structure held`,
        `BOS: close ${dir === 1 ? "above" : "below"} the last ${brk} candles (${fmt(ref)})`,
        `invalid ${dir === 1 ? "below" : "above"} ${fmt(sl)}`,
        ...(roomText ? [roomText] : []),
      ],
    };
  },
};
