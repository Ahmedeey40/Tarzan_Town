// TSC-3 — Structure Continuation, Machine 2's research model (docs/machine/strategy-tsc1.md, TSC-3 section).
// Rules fixed before testing; a change means a new version with its own full test. TSC-1 / TSC-2 are in git history.
// Buy (sell is the mirror), closed candles only:
//  1. Dow structure on D1 and H4: the last two confirmed swing highs rise and the last two confirmed swing lows rise, and
//     the last close is above the last confirmed swing low.
//  2. Pullback: within the last 10 entry candles at least 3 candles in a row make lower highs, and the lowest low stays
//     above the last confirmed H4 swing low.
//  3. Confirmation: close above the highest high of the previous 3 candles, first break only.
//  4. Stop below the pullback low minus 0.1 x ATR; one target (SCALP M30 2R, NORMAL H1 3R) and the nearest major opposite
//     liquidity (unbroken context swings, previous week high) must be at least that far, otherwise no trade.
// No indicator gives a direction: structure decides; ATR is only the stop buffer and the shared stop-size check.
import { knownSwings, type Analysis } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import type { FixedSetup } from "../trade.ts";
import type { Dir, Params, Vote } from "../types.ts";
import { atrE, finite, fmt, num, type Strategy } from "./common.ts";

export const TSC_VERSION = "TSC-3";

/** Unbroken swing points of `a` beyond `from` in direction dir, known at candle k. */
function unbroken(a: Analysis, k: number, dir: Dir, from: number, limit: number): number[] {
  if (k < 0) return [];
  const out: number[] = [];
  for (const swing of knownSwings(dir === 1 ? a.highs : a.lows, k, limit)) {
    if (dir === 1 ? swing.price <= from : swing.price >= from) continue;
    let broken = false;
    for (let j = swing.k + 1; j <= k && !broken; j++) broken = dir === 1 ? a.c.h[j] > swing.price : a.c.l[j] < swing.price;
    if (!broken) out.push(swing.price);
  }
  return out;
}

/** Nearest major opposite liquidity beyond the entry: unbroken context swings and the previous week extreme. */
export function nearestLiquidity(ctx: Ctx, dir: Dir, entry: number): number {
  const levels = [...unbroken(ctx.C, ctx.cx, dir, entry, 10), dir === 1 ? ctx.day.pwh : ctx.day.pwl]
    .filter((p) => Number.isFinite(p) && (dir === 1 ? p > entry : p < entry));
  if (!levels.length) return NaN;
  return dir === 1 ? Math.min(...levels) : Math.max(...levels);
}

/** Dow trend at candle k: higher highs and higher lows (or lower / lower), price not beyond the last swing. */
export function dowTrend(a: Analysis, k: number): -1 | 0 | 1 {
  if (k < 0) return 0;
  const [h2, h1] = knownSwings(a.highs, k, 2);
  const [l2, l1] = knownSwings(a.lows, k, 2);
  if (!h2 || !h1 || !l2 || !l1) return 0;
  const close = a.c.c[k];
  if (h2.price > h1.price && l2.price > l1.price && close > l2.price) return 1;
  if (h2.price < h1.price && l2.price < l1.price && close < h2.price) return -1;
  return 0;
}

export function tscClassification(tf: string): "SCALP" | "NORMAL" | null {
  return tf === "M30" ? "SCALP" : tf === "H1" ? "NORMAL" : null;
}

export const tsc: Strategy = {
  key: "tsc",
  primary: true,
  defaults: { look: 10, brk: 3, run: 3, sl_buffer_atr: 0.1, rr_scalp: 2, rr_normal: 3 },
  vote(ctx): Vote {
    if (ctx.s < 0 || ctx.cx < 0) return { dir: 0 };
    const s = dowTrend(ctx.S, ctx.s);
    return s !== 0 && s === dowTrend(ctx.C, ctx.cx) ? { dir: s, reason: "D1 and H4 structure agree" } : { dir: 0 };
  },
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    const kind = tscClassification(ctx.E.c.tf);
    if (!kind || ctx.s < 0 || ctx.cx < 0) return null;
    // 1. market condition
    const dir = dowTrend(ctx.S, ctx.s) as Dir | 0;
    if (!dir || dowTrend(ctx.C, ctx.cx) !== dir) return null;
    const c = ctx.E.c, i = ctx.i;
    const look = num(p, "look"), brk = num(p, "brk"), need = num(p, "run");
    if (i < look + brk + 2) return null;
    // 2. pullback: a run of lower highs (buys) / higher lows (sells), the setup swing never taken
    let streak = 0, best = 0, extreme = dir === 1 ? Infinity : -Infinity;
    for (let j = i - look; j < i; j++) {
      streak = (dir === 1 ? c.h[j] < c.h[j - 1] : c.l[j] > c.l[j - 1]) ? streak + 1 : 0;
      best = Math.max(best, streak);
      extreme = dir === 1 ? Math.min(extreme, c.l[j]) : Math.max(extreme, c.h[j]);
    }
    if (best < need) return null;
    const setupSwing = knownSwings(dir === 1 ? ctx.S.lows : ctx.S.highs, ctx.s, 1)[0];
    if (!setupSwing || (dir === 1 ? extreme <= setupSwing.price : extreme >= setupSwing.price)) return null;
    // 3. first close beyond the last `brk` candles
    let ref = dir === 1 ? -Infinity : Infinity, before = dir === 1 ? -Infinity : Infinity;
    for (let j = i - brk; j < i; j++) ref = dir === 1 ? Math.max(ref, c.h[j]) : Math.min(ref, c.l[j]);
    for (let j = i - brk - 1; j < i - 1; j++) before = dir === 1 ? Math.max(before, c.h[j]) : Math.min(before, c.l[j]);
    const close = c.c[i];
    if (!(dir === 1 ? close > ref : close < ref)) return null;
    if (dir === 1 ? c.c[i - 1] > before : c.c[i - 1] < before) return null;
    // 4. stop, target and room
    const atr = atrE(ctx);
    if (!finite(atr)) return null;
    extreme = dir === 1 ? Math.min(extreme, c.l[i]) : Math.max(extreme, c.h[i]);
    const sl = extreme - dir * num(p, "sl_buffer_atr") * atr;
    const risk = dir * (close - sl);
    if (!(risk > 0)) return null;
    const rr = num(p, kind === "SCALP" ? "rr_scalp" : "rr_normal");
    const liq = nearestLiquidity(ctx, dir, close);
    const room = Number.isFinite(liq) ? dir * (liq - close) / risk : Infinity;
    if (room < rr) return null;
    const target = close + dir * rr * risk;
    return {
      strategy: "tsc", dir, type: "market", entry: close, sl, tp1: target, tp2: target, tp3: null, trigger: close, expiryBars: 1, fixedRR: rr,
      reasons: [
        `${TSC_VERSION} ${kind}: ${dir === 1 ? "higher highs and higher lows" : "lower highs and lower lows"} on ${ctx.S.c.tf} and ${ctx.C.c.tf}`,
        `pullback of ${best} candles, ${ctx.S.c.tf} swing ${fmt(setupSwing.price)} held`,
        `close ${dir === 1 ? "above" : "below"} the last ${brk} candles (${fmt(ref)})`,
        `invalid ${dir === 1 ? "below" : "above"} ${fmt(sl)}`,
        Number.isFinite(liq) ? `room to liquidity ${fmt(liq)}: ${room.toFixed(1)}R` : "no major liquidity in the way",
      ],
    };
  },
};
