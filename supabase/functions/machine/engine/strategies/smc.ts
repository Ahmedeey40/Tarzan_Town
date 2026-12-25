// Smart Money Concepts: trend on the context and setup timeframes agree; the setup timeframe breaks structure (BOS)
// and leaves an order block; price returns into it and the entry timeframe confirms with a structure shift or pattern.
import { orderBlock, pattern, type StructEvent } from "../structure.ts";
import { equilibrium, targets } from "../targets.ts";
import type { Ctx } from "../context.ts";
import type { Params, Setup } from "../types.ts";
import { atrE, bool, finite, fmt, num, type Strategy } from "./common.ts";

function latestBos(ctx: Ctx, dir: 1 | -1, maxAge: number): StructEvent | null {
  const events = ctx.S.st.events;
  for (let k = events.length - 1; k >= 0; k--) {
    const event = events[k];
    if (event.i > ctx.s) continue;
    if (ctx.s - event.i > maxAge) return null;
    if (event.dir === dir) return event;
    return null; // a newer break the other way cancels the zone
  }
  return null;
}

export const smc: Strategy = {
  key: "smc",
  primary: true,
  // disp_atr: a setup candle between the order block and the break must have a body of at least this many ATR (0 = off).
  // fresh: the order block must not have been touched since the break (first retest only).
  defaults: { zone_age_bars: 30, touch_bars: 12, sl_buffer_atr: 0.1, premium_discount: true, disp_atr: 1, fresh: true },
  vote(ctx) {
    const trend = ctx.s >= 0 ? ctx.S.st.trend[ctx.s] : 0;
    return { dir: trend as -1 | 0 | 1, reason: trend ? `setup trend ${trend === 1 ? "up" : "down"}` : undefined };
  },
  setup(ctx, p: Params): Setup | null {
    if (ctx.s < 0 || ctx.cx < 0) return null;
    const dir = ctx.S.st.trend[ctx.s];
    if (!dir || ctx.C.st.trend[ctx.cx] !== dir) return null;
    const bos = latestBos(ctx, dir as 1 | -1, num(p, "zone_age_bars"));
    if (!bos) return null;
    const zone = orderBlock(ctx.S.c, bos);
    if (!zone) return null;
    if (num(p, "disp_atr") > 0) {
      const S = ctx.S;
      let displaced = false;
      for (let j = zone.k + 1; j <= bos.i && !displaced; j++) {
        const a = S.atr[j];
        displaced = Number.isFinite(a) && dir * (S.c.c[j] - S.c.o[j]) >= num(p, "disp_atr") * a;
      }
      if (!displaced) return null;
    }
    const c = ctx.E.c;
    const i = ctx.i;
    const atr = atrE(ctx);
    if (!finite(atr)) return null;
    // Price must have touched the zone in the last few entry candles, without closing through it.
    if (bool(p, "fresh")) {
      // Any touch of the zone after the break and before the current touch window makes it used, not fresh.
      const after = ctx.S.c.t[bos.i] + ctx.S.c.ms;
      const windowStart = Math.max(0, i - num(p, "touch_bars"));
      for (let j = windowStart - 1; j >= 0 && c.t[j] >= after; j--) {
        if (c.l[j] <= zone.top && c.h[j] >= zone.bottom) return null;
      }
    }
    let touched = -1;
    let extreme = dir === 1 ? Infinity : -Infinity;
    for (let j = Math.max(0, i - num(p, "touch_bars")); j <= i; j++) {
      if (c.t[j] < ctx.S.c.t[bos.i] + ctx.S.c.ms) continue;
      const inZone = dir === 1 ? c.l[j] <= zone.top && c.h[j] >= zone.bottom : c.h[j] >= zone.bottom && c.l[j] <= zone.top;
      if (inZone && touched < 0) touched = j;
      if (touched >= 0) extreme = dir === 1 ? Math.min(extreme, c.l[j]) : Math.max(extreme, c.h[j]);
      if (dir === 1 ? c.c[j] < zone.bottom : c.c[j] > zone.top) return null;
    }
    if (touched < 0) return null;
    const event = ctx.E.st.eventAt[i];
    const pat = pattern(c, i);
    const confirmed = (event && event.dir === dir) || pat.dir === dir;
    if (!confirmed) return null;
    const entry = c.c[i];
    if (bool(p, "premium_discount")) {
      const eq = equilibrium(ctx);
      if (!Number.isFinite(eq) || dir * (entry - eq) > 0) return null; // buys in discount, sells in premium
    }
    const sl = (dir === 1 ? Math.min(extreme, zone.bottom) : Math.max(extreme, zone.top)) - dir * num(p, "sl_buffer_atr") * atr;
    const t = targets(ctx, dir as 1 | -1, entry, sl);
    return {
      strategy: "smc", dir: dir as 1 | -1, type: "market", entry, sl, tp1: t.tp1, tp2: t.tp2, tp3: t.tp3, trigger: entry, expiryBars: 1,
      reasons: [`setup BOS at ${fmt(bos.level)}`, `order block ${fmt(zone.bottom)}–${fmt(zone.top)}`, event && event.dir === dir ? `entry ${event.kind}` : `entry ${pat.name}`, "context and setup trends agree", ...(bool(p, "premium_discount") ? [dir === 1 ? "in discount" : "in premium"] : [])],
    };
  },
};
