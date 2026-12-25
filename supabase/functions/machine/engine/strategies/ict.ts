// ICT: in a kill zone, price takes liquidity (sweep), then shifts structure with displacement and leaves a fair value gap.
// Entry: limit order at the middle of that gap. Stop: beyond the sweep. Bias must match the context timeframe trend.
import { parseWindow, inWindow } from "../time.ts";
import { equilibrium, targets } from "../targets.ts";
import { knownSwings } from "../analysis.ts";
import type { Ctx } from "../context.ts";
import type { Dir, Params, Setup } from "../types.ts";
import { atrE, bool, finite, fmt, num, type Strategy } from "./common.ts";

function swept(ctx: Ctx, dir: Dir, extreme: number, extremeK: number): string | null {
  // Did the low (or high) of the leg run through older liquidity?
  const atr = atrE(ctx);
  const list = knownSwings(dir === 1 ? ctx.E.lows : ctx.E.highs, extremeK - 1, 8);
  for (const swing of list) {
    if (swing.k >= extremeK) continue;
    const through = dir === 1 ? swing.price - extreme : extreme - swing.price;
    if (through > 0 && through <= 1.5 * atr) {
      const equal = list.some((other) => other !== swing && Math.abs(other.price - swing.price) <= 0.1 * atr);
      return `swept ${equal ? (dir === 1 ? "equal lows" : "equal highs") : dir === 1 ? "swing low" : "swing high"} ${fmt(swing.price)}`;
    }
  }
  const day = ctx.day;
  const refs: [number, string][] = dir === 1
    ? [[day.asiaDone ? day.asiaLow : NaN, "Asian low"], [day.pdl, "previous day low"], [day.pwl, "previous week low"], [day.pml, "previous month low"]]
    : [[day.asiaDone ? day.asiaHigh : NaN, "Asian high"], [day.pdh, "previous day high"], [day.pwh, "previous week high"], [day.pmh, "previous month high"]];
  for (const [price, name] of refs) {
    if (!Number.isFinite(price)) continue;
    const through = dir === 1 ? price - extreme : extreme - price;
    if (through > 0 && through <= 1.5 * atr) return `swept ${name} ${fmt(price)}`;
  }
  return null;
}

export const ict: Strategy = {
  key: "ict",
  primary: true,
  defaults: { killzones: true, london_kz: "02:00-05:00", ny_kz: "07:00-10:00", disp_atr: 1.0, disp_body_ratio: 0.6, sl_buffer_atr: 0.1, expiry_bars: 12, max_leg_bars: 40, premium_discount: false },
  vote(ctx) {
    const trend = ctx.cx >= 0 ? ctx.C.st.trend[ctx.cx] : 0;
    return { dir: trend as -1 | 0 | 1, reason: trend ? `context trend ${trend === 1 ? "up" : "down"}` : undefined };
  },
  setup(ctx, p: Params): Setup | null {
    const event = ctx.E.st.eventAt[ctx.i];
    if (!event) return null;
    const dir = event.dir;
    if (bool(p, "killzones")) {
      const [ls, le] = parseWindow(String(p.london_kz));
      const [ns, ne] = parseWindow(String(p.ny_kz));
      if (!inWindow(ctx.nyMinute, ls, le) && !inWindow(ctx.nyMinute, ns, ne)) return null;
    }
    const bias = ctx.cx >= 0 ? ctx.C.st.trend[ctx.cx] : 0;
    if (bias !== dir) return null;
    if (ctx.i - event.extremeK > num(p, "max_leg_bars")) return null;
    const atr = atrE(ctx);
    if (!finite(atr)) return null;
    const sweep = swept(ctx, dir, event.extreme, event.extremeK);
    if (!sweep) return null;
    const c = ctx.E.c;
    let displaced = false;
    for (let j = event.extremeK + 1; j <= ctx.i && !displaced; j++) {
      const body = dir * (c.c[j] - c.o[j]);
      const range = c.h[j] - c.l[j];
      displaced = body >= num(p, "disp_atr") * atr && range > 0 && body / range >= num(p, "disp_body_ratio");
    }
    if (!displaced) return null;
    // Newest gap in the direction of the move, made after the leg extreme.
    let gap = null;
    for (let g = ctx.E.gapFrom[event.extremeK + 1]; g < ctx.E.gaps.length && ctx.E.gaps[g].i <= ctx.i; g++) if (ctx.E.gaps[g].dir === dir) gap = ctx.E.gaps[g];
    if (!gap) return null;
    const entry = (gap.top + gap.bottom) / 2;
    if (bool(p, "premium_discount")) {
      const eq = equilibrium(ctx);
      if (!Number.isFinite(eq) || dir * (entry - eq) > 0) return null; // buys in discount, sells in premium
    }
    const sl = event.extreme - dir * num(p, "sl_buffer_atr") * atr;
    if (dir * (c.c[ctx.i] - entry) <= 0) return null;
    const t = targets(ctx, dir, entry, sl);
    return {
      strategy: "ict", dir, type: "limit", entry, sl, tp1: t.tp1, tp2: t.tp2, tp3: t.tp3, trigger: c.c[ctx.i], expiryBars: num(p, "expiry_bars"),
      reasons: [sweep, `${event.kind} at ${fmt(event.level)} with displacement`, `fair value gap ${fmt(gap.bottom)}–${fmt(gap.top)}`, "kill zone", "context trend agrees"],
    };
  },
};
