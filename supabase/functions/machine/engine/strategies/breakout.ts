// Breakout + retest (rulebook Entry Model C).
// BUY: a level known before (support/resistance cluster or previous day/week high) -> an entry candle CLOSES above it
// with momentum (body >= break_body_atr x ATR) -> price comes back to the broken level (retest) without closing back
// below it -> a bullish candle closes above the level (confirmation) -> entry at the next open. SL below the retest low
// plus a buffer; targets at the next liquidity. SELL is the mirror image. One signal per breakout: the confirmation must
// come on the first retest.
import type { Ctx } from "../context.ts";
import type { Dir, Params, Setup, Vote } from "../types.ts";
import { targets } from "../targets.ts";
import { atrE, finite, fmt, num, type Strategy } from "./common.ts";
import { levels as srLevels, sr } from "./sr.ts";

interface Break { dir: Dir; level: number; name: string; j: number }

function levelList(ctx: Ctx): { price: number; name: string }[] {
  const out = srLevels(ctx, sr.defaults).map((l) => ({ price: l.price, name: `level ${fmt(l.price)} (${l.touches} touches)` }));
  const d = ctx.day;
  for (const [price, name] of [[d.pdh, "previous day high"], [d.pdl, "previous day low"], [d.pwh, "previous week high"], [d.pwl, "previous week low"]] as [number, string][]) {
    if (Number.isFinite(price)) out.push({ price, name: `${name} ${fmt(price)}` });
  }
  return out;
}

/** The most recent breakout in the lookback window that still holds (no close back through the level since). */
function recentBreak(ctx: Ctx, p: Params): Break | null {
  const c = ctx.E.c;
  const i = ctx.i;
  const look = num(p, "break_lookback");
  const tolK = num(p, "tol_atr");
  const levels = levelList(ctx);
  if (!levels.length) return null;
  for (let j = i - 1; j >= Math.max(1, i - look); j--) {
    const a = ctx.E.atr[j];
    if (!Number.isFinite(a)) continue;
    const body = c.c[j] - c.o[j];
    const range = c.h[j] - c.l[j];
    if (Math.abs(body) < num(p, "break_body_atr") * a || range <= 0) continue;
    const dir: Dir = body > 0 ? 1 : -1;
    // Strong close: in the outer half of the candle, in the breakout direction.
    if (dir === 1 ? c.c[j] < c.l[j] + 0.5 * range : c.c[j] > c.h[j] - 0.5 * range) continue;
    const crossed = levels.filter((l) => (dir === 1 ? c.c[j] > l.price && c.c[j - 1] <= l.price : c.c[j] < l.price && c.c[j - 1] >= l.price));
    if (!crossed.length) continue;
    // The level nearest to the breakout close.
    const lv = crossed.reduce((best, l) => (Math.abs(c.c[j] - l.price) < Math.abs(c.c[j] - best.price) ? l : best));
    const tol = tolK * a;
    let holds = true;
    for (let k = j + 1; k <= i && holds; k++) holds = dir === 1 ? c.c[k] >= lv.price - tol : c.c[k] <= lv.price + tol;
    if (!holds) continue;
    return { dir, level: lv.price, name: lv.name, j };
  }
  return null;
}

export const breakout: Strategy = {
  key: "breakout",
  primary: true,
  defaults: { break_lookback: 12, break_body_atr: 0.8, tol_atr: 0.15, sl_buffer_atr: 0.1 },
  vote(ctx, p): Vote {
    const b = recentBreak(ctx, { ...breakout.defaults, ...(p ?? {}) });
    return b ? { dir: b.dir, reason: `held breakout of ${b.name}` } : { dir: 0 };
  },
  setup(ctx, p: Params): Setup | null {
    if (ctx.s < 0) return null;
    const b = recentBreak(ctx, p);
    if (!b) return null;
    const c = ctx.E.c;
    const i = ctx.i;
    const atr = atrE(ctx);
    if (!finite(atr)) return null;
    const dir = b.dir;
    const contextTrend = ctx.cx >= 0 ? ctx.C.st.trend[ctx.cx] : 0;
    if (contextTrend === -dir) return null;
    const tol = num(p, "tol_atr") * atr;
    // First retest after the breakout candle.
    let k0 = -1;
    for (let k = b.j + 1; k <= i; k++) {
      if (dir === 1 ? c.l[k] <= b.level + tol : c.h[k] >= b.level - tol) { k0 = k; break; }
    }
    if (k0 < 0 || k0 < i - 1) return null; // no retest yet, or the first retest was earlier (already judged)
    // Confirmation candle i: closes beyond the level, in the trade's direction.
    if (!(dir === 1 ? c.c[i] > b.level && c.c[i] > c.o[i] : c.c[i] < b.level && c.c[i] < c.o[i])) return null;
    let extreme = dir === 1 ? Infinity : -Infinity;
    for (let k = k0; k <= i; k++) extreme = dir === 1 ? Math.min(extreme, c.l[k]) : Math.max(extreme, c.h[k]);
    const entry = c.c[i];
    const sl = extreme - dir * num(p, "sl_buffer_atr") * atr;
    const t = targets(ctx, dir, entry, sl);
    return {
      strategy: "breakout", dir, type: "market", entry, sl, tp1: t.tp1, tp2: t.tp2, tp3: t.tp3, trigger: entry, expiryBars: 1,
      reasons: [`${dir === 1 ? "close above" : "close below"} ${b.name} with momentum`, `retest of ${fmt(b.level)}`, "confirmation candle", contextTrend ? "context trend agrees" : "context trend neutral"],
    };
  },
};
