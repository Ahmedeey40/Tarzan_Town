// Trend Pullback (TP-1), the only strategy of Machine 1 (docs/machine/strategy-trend-pullback.md).
// Rules (long; short is the mirror), all on closed candles:
//  1. Market condition: the context AND setup timeframes are in an up trend: close above EMA50 and EMA20 above EMA50.
//  2. Pullback: within the last `look` entry candles price touched the entry EMA20 (low <= EMA20) and no candle closed
//     below the entry EMA50 (the trend held).
//  3. Confirmation: this candle closes above the highest high of the previous `brk` candles and above EMA20, and the
//     previous candle had not already broken (only the first break after the pullback counts).
//  4. Stop: below the pullback's lowest low (the last `look` candles and this one) minus 0.1 x ATR.
//  5. Entry: market order at the next open; one fixed target per classification (SCALP M30 = 2R, NORMAL H1 = 3R; BTCUSD
//     NORMAL = 4R) — everything closes there, no partials.
// Shared checks (engine/validate.ts, backtest.ts): stop 0.5–3 ATR, cost <= 5% of risk, no late fill (0.5 ATR), one position
// per stream, no setup against an open position's direction, weekly close, news filter.
import type { Analysis } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import type { FixedSetup } from "../trade.ts";
import type { Dir, Params, Vote } from "../types.ts";
import { atrE, finite, fmt, num, type Strategy } from "./common.ts";

export const TREND_PULLBACK_VERSION = "TP-1";

/** SCALP on 30-minute entries, NORMAL on 1-hour entries. Other timeframes are not part of the strategy. */
export function classification(tf: string): "SCALP" | "NORMAL" | null {
  return tf === "M30" ? "SCALP" : tf === "H1" ? "NORMAL" : null;
}

/** Trend of a timeframe on candle k: close above EMA50 and EMA20 above EMA50 (up), the mirror (down), else 0. */
export function emaTrend(a: Analysis, k: number): -1 | 0 | 1 {
  if (k < 1) return 0;
  const close = a.c.c[k], e20 = a.ema20[k], e50 = a.ema50[k];
  if (!finite(close, e20, e50)) return 0;
  if (close > e50 && e20 > e50) return 1;
  if (close < e50 && e20 < e50) return -1;
  return 0;
}

export const trendPullback: Strategy = {
  key: "trend_pullback",
  primary: true,
  defaults: { look: 10, brk: 3, sl_buffer_atr: 0.1, rr_scalp: 2, rr_normal: 3 },
  vote: (ctx: Ctx): Vote => ({ dir: ctx.s >= 0 ? emaTrend(ctx.S, ctx.s) : 0 }),
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    const kind = classification(ctx.E.c.tf);
    if (!kind || ctx.s < 0 || ctx.cx < 0) return null;
    // 1. market condition
    const dir = emaTrend(ctx.S, ctx.s) as Dir | 0;
    if (!dir || emaTrend(ctx.C, ctx.cx) !== dir) return null;
    const E = ctx.E, c = E.c, i = ctx.i;
    const look = num(p, "look"), brk = num(p, "brk");
    if (i < look + brk + 1) return null;
    // 2. pullback that held the trend
    let touched = false, held = true, extreme = dir === 1 ? Infinity : -Infinity;
    for (let j = i - look; j < i; j++) {
      if (dir === 1 ? c.l[j] <= E.ema20[j] : c.h[j] >= E.ema20[j]) touched = true;
      if (dir === 1 ? c.c[j] < E.ema50[j] : c.c[j] > E.ema50[j]) held = false;
      extreme = dir === 1 ? Math.min(extreme, c.l[j]) : Math.max(extreme, c.h[j]);
    }
    if (!touched || !held) return null;
    // 3. first close beyond the last `brk` candles
    let ref = dir === 1 ? -Infinity : Infinity, before = dir === 1 ? -Infinity : Infinity;
    for (let j = i - brk; j < i; j++) ref = dir === 1 ? Math.max(ref, c.h[j]) : Math.min(ref, c.l[j]);
    for (let j = i - brk - 1; j < i - 1; j++) before = dir === 1 ? Math.max(before, c.h[j]) : Math.min(before, c.l[j]);
    const close = c.c[i];
    if (!(dir === 1 ? close > ref && close > E.ema20[i] : close < ref && close < E.ema20[i])) return null;
    if (dir === 1 ? c.c[i - 1] > before : c.c[i - 1] < before) return null;
    // 4. stop beyond the pullback extreme
    const atr = atrE(ctx);
    if (!finite(atr)) return null;
    extreme = dir === 1 ? Math.min(extreme, c.l[i]) : Math.max(extreme, c.h[i]);
    const sl = extreme - dir * num(p, "sl_buffer_atr") * atr;
    const risk = dir * (close - sl);
    if (!(risk > 0)) return null;
    // 5. one fixed target
    const rr = num(p, kind === "SCALP" ? "rr_scalp" : "rr_normal");
    const target = close + dir * rr * risk;
    return {
      strategy: "trend_pullback", dir, type: "market", entry: close, sl, tp1: target, tp2: target, tp3: null,
      trigger: close, expiryBars: 1, fixedRR: rr,
      reasons: [
        `${TREND_PULLBACK_VERSION} ${kind}: ${dir === 1 ? "up" : "down"} trend on ${ctx.S.c.tf} and ${ctx.C.c.tf}`,
        `pullback to the ${c.tf} EMA20 within ${look} candles, trend held`,
        `close ${dir === 1 ? "above" : "below"} the last ${brk} candles (${fmt(ref)})`,
        `invalid ${dir === 1 ? "below" : "above"} ${fmt(sl)} (pullback ${dir === 1 ? "low" : "high"} ${fmt(extreme)})`,
        `target ${rr}R at ${fmt(target)}`,
      ],
    };
  },
};
