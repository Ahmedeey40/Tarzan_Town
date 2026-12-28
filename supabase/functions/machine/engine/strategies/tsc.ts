// TSC-2 — Structure Continuation (docs/machine/strategy-tsc1.md, TSC-2 section). Rules fixed before testing; changes = new version.
// Long (short is the mirror):
//  1. context and setup timeframe structure trends are up;
//  2. the entry timeframe had turned down (counter-trend leg) and now closes above its last confirmed swing high (CHOCH up)
//     with a strong bullish candle (body >= 50% of range);
//  3. the leg's low reached the discount half of the setup timeframe's dealing range;
//  4. optional (variant): the leg's low took sell-side liquidity (previous day low or the last setup swing low before the leg);
//  5. the close is at most 0.5 x risk beyond the broken level (no chasing);
//  6. stop below the leg's low minus 0.1 x ATR; the nearest major opposite liquidity (unbroken context timeframe swings,
//     previous week high) must be at least `room_r` R away, otherwise no trade. (TSC-1 also counted setup swings and the
//     previous day high: in a continuation those are the levels expected to break, and 94% of setups failed on them.)
// Decisions use price structure only; ATR is a volatility yardstick (buffer). Validation (stop size, cost, duplicates) is
// shared with every strategy (engine/validate.ts, engine/backtest.ts).
import { knownSwings, type Analysis } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import type { FixedSetup } from "../trade.ts";
import type { Dir, Params, Vote } from "../types.ts";
import { atrE, bool, finite, fmt, num, type Strategy } from "./common.ts";

export const TSC_VERSION = "TSC-2";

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
  const levels = [
    ...unbroken(ctx.C, ctx.cx, dir, entry, 10),
    dir === 1 ? ctx.day.pwh : ctx.day.pwl,
  ].filter((p) => Number.isFinite(p) && (dir === 1 ? p > entry : p < entry));
  if (!levels.length) return NaN;
  return dir === 1 ? Math.min(...levels) : Math.max(...levels);
}

/** Setup timeframe dealing range middle (last known swing high and low). */
function middle(ctx: Ctx): number {
  const hi = ctx.S.st.lastHigh[ctx.s], lo = ctx.S.st.lastLow[ctx.s];
  if (hi < 0 || lo < 0) return NaN;
  return (ctx.S.highs[hi].price + ctx.S.lows[lo].price) / 2;
}

/** Last setup-timeframe swing on the liquidity side that formed before `before` (ms), known now. */
function setupSwingBefore(ctx: Ctx, dir: Dir, before: number): number {
  for (const swing of knownSwings(dir === 1 ? ctx.S.lows : ctx.S.highs, ctx.s, 10)) {
    if (ctx.S.c.t[swing.k] < before) return swing.price;
  }
  return NaN;
}

export const tsc: Strategy = {
  key: "tsc",
  primary: true,
  defaults: { sweep: false, room_r: 3, rr: 0, sl_buffer_atr: 0.1, strong_body: 0.5, max_chase_r: 0.5 },
  vote(ctx): Vote {
    if (ctx.s < 0 || ctx.cx < 0) return { dir: 0 };
    const s = ctx.S.st.trend[ctx.s], c = ctx.C.st.trend[ctx.cx];
    return s !== 0 && s === c ? { dir: s as Dir, reason: "setup and context structure agree" } : { dir: 0 };
  },
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    if (ctx.s < 0 || ctx.cx < 0) return null;
    // 1. market condition
    const dir = ctx.S.st.trend[ctx.s] as Dir | 0;
    if (!dir || ctx.C.st.trend[ctx.cx] !== dir) return null;
    // 2. confirmation: CHOCH back in the trend direction on this candle, strong candle
    const E = ctx.E, c = E.c, i = ctx.i;
    const ev = E.st.eventAt[i];
    if (!ev || ev.kind !== "CHOCH" || ev.dir !== dir) return null;
    const range = c.h[i] - c.l[i];
    const body = dir * (c.c[i] - c.o[i]);
    if (!(range > 0) || body < num(p, "strong_body") * range) return null;
    // 3. location: the leg reached discount (buys) / premium (sells)
    const mid = middle(ctx);
    if (!finite(mid) || (dir === 1 ? ev.extreme > mid : ev.extreme < mid)) return null;
    // 4. optional liquidity sweep
    if (bool(p, "sweep")) {
      const legStart = c.t[ev.swingK];
      const prior = setupSwingBefore(ctx, dir, legStart);
      const pd = dir === 1 ? ctx.day.pdl : ctx.day.pdh;
      const swept = [prior, pd].some((lvl) => Number.isFinite(lvl) && (dir === 1 ? ev.extreme < lvl : ev.extreme > lvl));
      if (!swept) return null;
    }
    const atr = atrE(ctx);
    if (!finite(atr)) return null;
    const entry = c.c[i];
    const sl = ev.extreme - dir * num(p, "sl_buffer_atr") * atr;
    const risk = dir * (entry - sl);
    if (!(risk > 0)) return null;
    // 5. no chasing
    if (dir * (entry - ev.level) > num(p, "max_chase_r") * risk) return null;
    // 6. room to the opposite liquidity
    const liq = nearestLiquidity(ctx, dir, entry);
    const room = Number.isFinite(liq) ? dir * (liq - entry) / risk : Infinity;
    if (room < num(p, "room_r")) return null;
    const rr = num(p, "rr");
    const target = rr > 0 ? rr : num(p, "room_r");
    return {
      strategy: "tsc", dir, type: "market", entry, sl,
      tp1: entry + dir * risk, tp2: entry + dir * target * risk, tp3: null,
      trigger: entry, expiryBars: 1, ...(rr > 0 ? { fixedRR: rr } : {}),
      reasons: [
        `${TSC_VERSION}: setup and context structure ${dir === 1 ? "up" : "down"}`,
        `pullback reached ${dir === 1 ? "discount" : "premium"} (${fmt(ev.extreme)} vs middle ${fmt(mid)})`,
        `CHOCH ${dir === 1 ? "above" : "below"} ${fmt(ev.level)} with a strong candle`,
        Number.isFinite(liq) ? `room to liquidity ${fmt(liq)}: ${room.toFixed(1)}R` : "no opposite liquidity in range",
        `invalid ${dir === 1 ? "below" : "above"} ${fmt(sl)}`,
      ],
    };
  },
};
