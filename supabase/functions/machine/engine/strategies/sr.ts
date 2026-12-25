// Support and resistance: levels where setup-timeframe swings cluster; a rejection candle at a level is the entry.
import { knownSwings } from "../analysis.ts";
import { clusterLevels, pattern, type Level } from "../structure.ts";
import type { Ctx } from "../context.ts";
import type { Params, Setup, Vote } from "../types.ts";
import { atrE, bool, finite, fmt, num, type Strategy } from "./common.ts";

let cacheKey = "";
let cacheLevels: Level[] = [];

export function levels(ctx: Ctx, p: Params): Level[] {
  if (ctx.s < 0) return [];
  const atrS = ctx.S.atr[ctx.s];
  if (!finite(atrS)) return [];
  const key = `${ctx.S.c.t[0]}|${ctx.s}|${ctx.day.day}|${p.lookback_swings}|${p.tol_atr}|${p.touches}`;
  if (key === cacheKey) return cacheLevels;
  const count = num(p, "lookback_swings");
  const prices = [...knownSwings(ctx.S.highs, ctx.s, count), ...knownSwings(ctx.S.lows, ctx.s, count)].map((s) => s.price);
  // Previous day, week and month highs/lows count as one touch each.
  const d = ctx.day;
  prices.push(...[d.pdh, d.pdl, d.pwh, d.pwl, d.pmh, d.pml].filter(Number.isFinite));
  cacheLevels = clusterLevels(prices, num(p, "tol_atr") * atrS, num(p, "touches"));
  cacheKey = key;
  return cacheLevels;
}

export const sr: Strategy = {
  key: "sr",
  primary: true,
  // require_structure: Model E step 3, the entry timeframe's structure must already point the trade's way.
  defaults: { touches: 2, tol_atr: 0.3, lookback_swings: 40, sl_buffer_atr: 0.15, require_structure: true },
  vote(ctx, p): Vote {
    const list = levels(ctx, p);
    if (!list.length || ctx.s < 0) return { dir: 0 };
    const close = ctx.E.c.c[ctx.i];
    const atrS = ctx.S.atr[ctx.s];
    let below = -Infinity;
    let above = Infinity;
    for (const level of list) {
      if (level.price <= close) below = Math.max(below, level.price);
      else above = Math.min(above, level.price);
    }
    const nearSupport = close - below <= atrS;
    const nearResistance = above - close <= atrS;
    if (nearSupport && !nearResistance) return { dir: 1, reason: `near support ${fmt(below)}` };
    if (nearResistance && !nearSupport) return { dir: -1, reason: `near resistance ${fmt(above)}` };
    return { dir: 0 };
  },
  setup(ctx, p: Params): Setup | null {
    const list = levels(ctx, p);
    if (!list.length) return null;
    const c = ctx.E.c;
    const i = ctx.i;
    const pat = pattern(c, i);
    if (!pat.dir) return null;
    const atr = atrE(ctx);
    const tol = num(p, "tol_atr") * ctx.S.atr[ctx.s];
    if (!finite(atr, tol)) return null;
    const dir = pat.dir;
    const contextTrend = ctx.cx >= 0 ? ctx.C.st.trend[ctx.cx] : 0;
    if (contextTrend === -dir) return null;
    if (bool(p, "require_structure") && ctx.E.st.trend[i] !== dir) return null;
    // The level that was tested: the candle reached it and closed on the right side.
    const tested = list.filter((level) => dir === 1 ? c.l[i] <= level.price + tol && c.c[i] > level.price : c.h[i] >= level.price - tol && c.c[i] < level.price);
    if (!tested.length) return null;
    const level = tested.reduce((best, x) => (x.touches > best.touches ? x : best));
    const entry = c.c[i];
    const sl = (dir === 1 ? Math.min(c.l[i], level.price - tol) : Math.max(c.h[i], level.price + tol)) - dir * num(p, "sl_buffer_atr") * atr;
    const risk = Math.abs(entry - sl);
    const next = list.map((x) => x.price).filter((price) => dir * (price - entry) > 0.3 * risk).sort((a, b) => dir * (a - b));
    return {
      strategy: "sr", dir, type: "market", entry, sl, tp1: entry + dir * risk, tp2: next[0] ?? NaN, tp3: next[1] ?? null, trigger: entry, expiryBars: 1,
      reasons: [`${dir === 1 ? "support" : "resistance"} ${fmt(level.price)} (${level.touches} touches)`, `${pat.name} rejection`, contextTrend ? "context trend agrees" : "context trend neutral", ...(bool(p, "require_structure") ? ["entry structure agrees"] : [])],
    };
  },
};
