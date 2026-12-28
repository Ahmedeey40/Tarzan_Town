// H4S — H4 swing structure, Machine 2's research model (docs/machine/strategy-h4-swing.md). Rules fixed before testing.
// No indicator. Buy (sell is the mirror), closed candles only:
//  1. D1 bias: last D1 structure break up (bias "A") or D1 close in the premium half of its 20-candle range (bias "B").
//  2. Newest confirmed H4 swing high came after the newest swing low (up-leg); middle = (high + low) / 2.
//  3. Within the last 6 H4 candles price reached the middle (discount) and none closed below the swing low.
//  4. H4 close above the last 3 candles' highest high, first break only.
//  5. Stop below the pullback low - 0.1 x ATR; one target (rr).
import { knownSwings } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import type { FixedSetup } from "../trade.ts";
import type { Dir, Params, Vote } from "../types.ts";
import { atrE, finite, fmt, num, type Strategy } from "./common.ts";
import { rangeFlow } from "./prs.ts";

export const H4S_VERSION = "H4S-1";

function bias(ctx: Ctx, p: Params): -1 | 0 | 1 {
  if (ctx.cx < 0) return 0;
  return String(p.bias) === "B" ? rangeFlow(ctx.C, ctx.cx, 20) : (ctx.C.st.trend[ctx.cx] as -1 | 0 | 1);
}

export const h4Swing: Strategy = {
  key: "swing",
  primary: true,
  defaults: { bias: "A", rr: 3, look: 6, brk: 3, sl_buffer_atr: 0.1 },
  vote: (ctx: Ctx, p: Params): Vote => ({ dir: bias(ctx, { bias: "A", ...(p ?? {}) }) }),
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    if (ctx.E.c.tf !== "H4") return null;
    const dir = bias(ctx, p) as Dir | 0;
    if (!dir) return null;
    const E = ctx.E, c = E.c, i = ctx.i;
    const look = num(p, "look"), brk = num(p, "brk");
    if (i < look + brk + 2) return null;
    // 2. the newest H4 leg points the bias way
    const hi = knownSwings(E.highs, i, 1)[0], lo = knownSwings(E.lows, i, 1)[0];
    if (!hi || !lo || (dir === 1 ? !(hi.k > lo.k) : !(lo.k > hi.k))) return null;
    const mid = (hi.price + lo.price) / 2;
    const anchor = dir === 1 ? lo.price : hi.price;
    // 3. pullback into the discount (premium) of that leg, structure held
    let touched = false, extreme = dir === 1 ? Infinity : -Infinity;
    for (let j = i - look; j < i; j++) {
      if (dir === 1 ? c.l[j] <= mid : c.h[j] >= mid) touched = true;
      if (dir === 1 ? c.c[j] < anchor : c.c[j] > anchor) return null;
      extreme = dir === 1 ? Math.min(extreme, c.l[j]) : Math.max(extreme, c.h[j]);
    }
    if (!touched) return null;
    // 4. first break of the last `brk` candles
    let ref = dir === 1 ? -Infinity : Infinity, before = dir === 1 ? -Infinity : Infinity;
    for (let j = i - brk; j < i; j++) ref = dir === 1 ? Math.max(ref, c.h[j]) : Math.min(ref, c.l[j]);
    for (let j = i - brk - 1; j < i - 1; j++) before = dir === 1 ? Math.max(before, c.h[j]) : Math.min(before, c.l[j]);
    const close = c.c[i];
    if (!(dir === 1 ? close > ref : close < ref)) return null;
    if (dir === 1 ? c.c[i - 1] > before : c.c[i - 1] < before) return null;
    // 5. stop and one target
    const atr = atrE(ctx);
    if (!finite(atr)) return null;
    extreme = dir === 1 ? Math.min(extreme, c.l[i]) : Math.max(extreme, c.h[i]);
    const sl = extreme - dir * num(p, "sl_buffer_atr") * atr;
    const risk = dir * (close - sl);
    if (!(risk > 0)) return null;
    const rr = num(p, "rr");
    const target = close + dir * rr * risk;
    return {
      strategy: "swing", dir, type: "market", entry: close, sl, tp1: target, tp2: target, tp3: null, trigger: close, expiryBars: 1, fixedRR: rr,
      reasons: [
        `${H4S_VERSION} NORMAL: D1 bias ${dir === 1 ? "up" : "down"} (${String(p.bias) === "B" ? "range premium/discount" : "structure"})`,
        `H4 leg ${fmt(lo.price)}-${fmt(hi.price)}, pullback into the ${dir === 1 ? "discount" : "premium"} (middle ${fmt(mid)})`,
        `BOS: H4 close ${dir === 1 ? "above" : "below"} the last ${brk} candles (${fmt(ref)})`,
        `invalid ${dir === 1 ? "below" : "above"} ${fmt(sl)}`,
      ],
    };
  },
};
