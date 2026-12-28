// DRAW-1 — trade toward a fresh 4H zone (the draw on liquidity), Machine 2 research model (docs/machine/strategy-draw.md).
// Rules fixed before testing. Buy (sell is the mirror), closed candles only:
//  1. Magnet: the nearest 4H supply zone (OB/4H or FVG/4H) above the entry, made in the last 60 4H candles and never
//     touched since (no closed 4H candle, and no entry candle after the last 4H close, reached its bottom).
//  2. The nearest known H1 swing high above the entry lies in the magnet (bottom - 0.25 x 4H ATR .. top + 0.25 x 4H ATR).
//  3. Entry-timeframe CHoCH up on this close; its leg low <= 16 candles old and below the last H1 swing low known before it.
//  4. Target = magnet bottom, stop = leg low - 0.1 x ATR; target >= 2R (SCALP M5) / 3R (NORMAL M15).
//  5. One entry per magnet. 6. Param bias "D1": D1 structure trend must agree; "none": no bias.
import { aggregate } from "../aggregate.ts";
import { analyse, knownSwings, type Analysis } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import type { StructEvent } from "../structure.ts";
import type { FixedSetup } from "../trade.ts";
import type { Candles, Dir, Params, Vote } from "../types.ts";
import { finite, fmt, type Strategy } from "./common.ts";
import { zonesOf, type HtfZone } from "./smc_htf.ts";

export const DRAW_VERSION = "DRAW-1";
const LIFE = 60;
const LEG_MAX = 16;

function lowerBound(t: number[], x: number) {
  let lo = 0, hi = t.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (t[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
/** Last candle of c closed by `time` (-1 if none). */
const closedBy = (c: Candles, time: number) => lowerBound(c.t, time - c.ms + 1) - 1;

const dailyCache = new WeakMap<Candles, Analysis>();
function dailyTrend(ctx: Ctx): -1 | 0 | 1 {
  let d = dailyCache.get(ctx.S.c);
  if (!d) {
    d = analyse(aggregate(ctx.S.c, "D1"), ctx.settings.risk.atr_period);
    dailyCache.set(ctx.S.c, d);
  }
  const k = closedBy(d.c, ctx.now);
  return k < 0 ? 0 : (d.st.trend[k] as -1 | 0 | 1);
}

const chochCache = new WeakMap<Candles, number[]>();
function chochIndex(E: Analysis): number[] {
  let list = chochCache.get(E.c);
  if (!list) {
    list = E.st.events.filter((e) => e.kind === "CHOCH").map((e) => e.i);
    chochCache.set(E.c, list);
  }
  return list;
}

interface Plan {
  zone: HtfZone;
  target: number;
  sl: number;
  rr: number;
  swept: number;
  liquidity: number;
}

/** Rules 1-4 for the CHoCH event `ev` closing entry candle m (state as known at that close). */
function plan(ctx: Ctx, ev: StructEvent, m: number, minR: number): Plan | null {
  const E = ctx.E, S = ctx.S, C = ctx.C, c = E.c, h4 = C.c, d = ev.dir;
  if (ev.kind !== "CHOCH" || m - ev.extremeK > LEG_MAX) return null;
  // 3. sell-side liquidity taken by the leg
  const swing = knownSwings(d === 1 ? S.lows : S.highs, closedBy(S.c, c.t[ev.extremeK]), 1)[0];
  if (!swing || !(d === 1 ? ev.extreme < swing.price : ev.extreme > swing.price)) return null;
  const close = c.t[m] + c.ms, entry = c.c[m];
  const cx = closedBy(h4, close);
  if (cx < 3) return null;
  const atr4 = C.atr[cx];
  if (!finite(atr4)) return null;
  // 1. the magnet: the nearest untouched 4H zone of the other side
  const firstOpen = lowerBound(c.t, h4.t[cx] + h4.ms);
  let zone: HtfZone | null = null;
  for (const z of zonesOf(C)) {
    if (z.k > cx || z.k < cx - LIFE || z.dir !== -d || z.kind === "BBR/4H") continue;
    if (d === 1 ? !(z.bottom > entry) : !(z.top < entry)) continue;
    let touched = false;
    for (let k = z.k + 1; k <= cx && !touched; k++) if (d === 1 ? h4.h[k] >= z.bottom : h4.l[k] <= z.top) touched = true;
    for (let j = firstOpen; j <= m && !touched; j++) if (d === 1 ? c.h[j] >= z.bottom : c.l[j] <= z.top) touched = true;
    if (touched) continue;
    if (!zone || (d === 1 ? z.bottom < zone.bottom : z.top > zone.top)) zone = z;
  }
  if (!zone) return null;
  // 2. the nearest H1 liquidity on the way sits in the magnet
  const ahead = knownSwings(d === 1 ? S.highs : S.lows, closedBy(S.c, close), 20).filter((s) => d === 1 ? s.price > entry : s.price < entry);
  if (!ahead.length) return null;
  const nearest = ahead.reduce((a, b) => (d === 1 ? (b.price < a.price ? b : a) : (b.price > a.price ? b : a)));
  if (!(nearest.price >= zone.bottom - 0.25 * atr4 && nearest.price <= zone.top + 0.25 * atr4)) return null;
  // 4. target at the magnet's near edge, enough room
  const atr = E.atr[m];
  if (!finite(atr)) return null;
  const sl = ev.extreme - d * 0.1 * atr;
  const risk = d * (entry - sl);
  if (!(risk > 0)) return null;
  const target = d === 1 ? zone.bottom : zone.top;
  const rr = d * (target - entry) / risk;
  if (!(rr >= minR)) return null;
  return { zone, target, sl, rr, swept: swing.price, liquidity: nearest.price };
}

const same = (a: HtfZone, b: HtfZone) => a.k === b.k && a.kind === b.kind && a.top === b.top && a.bottom === b.bottom;

export const smcDraw: Strategy = {
  key: "smc_draw",
  primary: true,
  defaults: { bias: "none", min_r_scalp: 2, min_r_normal: 3 },
  vote: (ctx: Ctx): Vote => ({ dir: ctx.cx < 0 ? 0 : (ctx.C.st.trend[ctx.cx] as -1 | 0 | 1) }),
  setup(ctx: Ctx, p: Params): FixedSetup | null {
    const E = ctx.E, c = E.c, i = ctx.i;
    const kind = c.tf === "M5" ? "SCALP" : c.tf === "M15" ? "NORMAL" : null;
    if (!kind || ctx.cx < 3 || ctx.s < 0) return null;
    const ev = E.st.eventAt[i];
    if (!ev || ev.kind !== "CHOCH") return null;
    const dir = ev.dir as Dir;
    if (String(p.bias) === "D1" && dailyTrend(ctx) !== dir) return null;
    const minR = Number(kind === "SCALP" ? p.min_r_scalp : p.min_r_normal);
    const now = plan(ctx, ev, i, minR);
    if (!now) return null;
    // 5. one entry per magnet: no earlier qualifying CHoCH toward the same zone
    const h4 = ctx.C.c;
    const start = lowerBound(c.t, h4.t[now.zone.k] + h4.ms);
    const list = chochIndex(E);
    for (let n = lowerBound(list, start); n < list.length && list[n] < i; n++) {
      const m = list[n], e = E.st.eventAt[m]!;
      if (e.dir !== dir) continue;
      const earlier = plan(ctx, e, m, minR);
      if (earlier && same(earlier.zone, now.zone)) return null;
    }
    const entry = c.c[i];
    return {
      strategy: "smc_draw", dir, type: "market", entry, sl: now.sl, tp1: now.target, tp2: now.target, tp3: null, trigger: entry, expiryBars: 1,
      fixedRR: now.rr,
      reasons: [
        `${DRAW_VERSION} ${kind}: magnet ${now.zone.kind} ${fmt(now.zone.bottom)}-${fmt(now.zone.top)} untouched, H1 liquidity ${fmt(now.liquidity)} in it${String(p.bias) === "D1" ? ", D1 trend agrees" : ""}`,
        `liquidity taken at ${fmt(ev.extreme)} (${dir === 1 ? "below" : "above"} the H1 swing ${fmt(now.swept)})`,
        `${c.tf} CHoCH ${dir === 1 ? "up" : "down"} through ${fmt(ev.level)}, closed`,
        `target ${fmt(now.target)} (${now.rr.toFixed(2)}R) at the magnet; invalid ${dir === 1 ? "below" : "above"} ${fmt(now.sl)}`,
      ],
    };
  },
};
