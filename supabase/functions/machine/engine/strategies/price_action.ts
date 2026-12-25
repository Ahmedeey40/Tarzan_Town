// Price action.
// model "G" (rulebook Entry Model G, default): the setup timeframe's structure gives the direction; a rejection pattern
//   forms AT a level (support/resistance cluster, previous day/week high or low, Asian high/low); the NEXT candle must
//   close beyond the pattern candle (confirmation); entry at the following open. A pattern alone never makes a trade.
// model "trend" (the first version): setup EMA 50 trend + a pattern at a 10-candle pullback low/high.
import { pattern } from "../structure.ts";
import { targets } from "../targets.ts";
import type { Ctx } from "../context.ts";
import type { Params, Setup, Vote } from "../types.ts";
import { atrE, finite, fmt, num, type Strategy } from "./common.ts";
import { levels as srLevels, sr } from "./sr.ts";

function emaTrend(ctx: Ctx): -1 | 0 | 1 {
  const s = ctx.s;
  if (s < 5) return 0;
  const e = ctx.S.ema50;
  if (!finite(e[s], e[s - 5])) return 0;
  const close = ctx.S.c.c[s];
  if (close > e[s] && e[s] > e[s - 5]) return 1;
  if (close < e[s] && e[s] < e[s - 5]) return -1;
  return 0;
}

const structureTrend = (ctx: Ctx): -1 | 0 | 1 => (ctx.s >= 0 ? (ctx.S.st.trend[ctx.s] as -1 | 0 | 1) : 0);

/** Levels a pattern may react to: S/R clusters plus the previous day/week highs and lows and the Asian range. */
function locations(ctx: Ctx): { price: number; name: string }[] {
  const out = srLevels(ctx, sr.defaults).map((l) => ({ price: l.price, name: `level ${fmt(l.price)} (${l.touches} touches)` }));
  const d = ctx.day;
  const named: [number, string][] = [[d.pdh, "previous day high"], [d.pdl, "previous day low"], [d.pwh, "previous week high"], [d.pwl, "previous week low"]];
  if (d.asiaDone) named.push([d.asiaHigh, "Asian high"], [d.asiaLow, "Asian low"]);
  for (const [price, name] of named) if (Number.isFinite(price)) out.push({ price, name: `${name} ${fmt(price)}` });
  return out;
}

function modelG(ctx: Ctx, p: Params): Setup | null {
  const dir = structureTrend(ctx);
  if (!dir) return null;
  const c = ctx.E.c;
  const i = ctx.i;
  if (i < 2 || ctx.s < 0) return null;
  const k = i - 1; // the pattern candle; candle i is the confirmation
  const pat = pattern(c, k);
  if (pat.dir !== dir) return null;
  // Next-candle confirmation: candle i closes beyond the pattern candle, in the trade's direction.
  if (!(dir === 1 ? c.c[i] > c.h[k] && c.c[i] > c.o[i] : c.c[i] < c.l[k] && c.c[i] < c.o[i])) return null;
  const atr = atrE(ctx);
  const tol = num(p, "level_tol_atr") * ctx.S.atr[ctx.s];
  if (!finite(atr, tol)) return null;
  // Location: the pattern candle reached a level and closed on the right side of it.
  const at = locations(ctx).filter((l) => dir === 1 ? c.l[k] <= l.price + tol && c.c[k] > l.price : c.h[k] >= l.price - tol && c.c[k] < l.price);
  if (!at.length) return null;
  const entry = c.c[i];
  const sl = (dir === 1 ? Math.min(c.l[k], c.l[i]) : Math.max(c.h[k], c.h[i])) - dir * num(p, "sl_buffer_atr") * atr;
  const t = targets(ctx, dir, entry, sl);
  return {
    strategy: "price_action", dir, type: "market", entry, sl, tp1: t.tp1, tp2: t.tp2, tp3: t.tp3, trigger: entry, expiryBars: 1,
    reasons: [`${pat.name} at ${at[0].name}`, "next candle closed beyond it", `setup structure ${dir === 1 ? "up" : "down"}`],
  };
}

function modelTrend(ctx: Ctx, p: Params): Setup | null {
  const dir = emaTrend(ctx);
  if (!dir) return null;
  const c = ctx.E.c;
  const i = ctx.i;
  const pat = pattern(c, i);
  if (pat.dir !== dir) return null;
  const look = num(p, "pullback_bars");
  if (i < look) return null;
  for (let j = i - look; j < i; j++) if (dir === 1 ? c.l[j] < c.l[i] : c.h[j] > c.h[i]) return null;
  const atr = atrE(ctx);
  if (!finite(atr)) return null;
  const entry = c.c[i];
  const sl = (dir === 1 ? c.l[i] : c.h[i]) - dir * num(p, "sl_buffer_atr") * atr;
  const t = targets(ctx, dir, entry, sl);
  return {
    strategy: "price_action", dir, type: "market", entry, sl, tp1: t.tp1, tp2: t.tp2, tp3: t.tp3, trigger: entry, expiryBars: 1,
    reasons: [`${pat.name} at a ${look}-candle pullback ${dir === 1 ? "low" : "high"} ${fmt(dir === 1 ? c.l[i] : c.h[i])}`, "setup EMA 50 trend agrees"],
  };
}

export const priceAction: Strategy = {
  key: "price_action",
  primary: true,
  defaults: { model: "G", level_tol_atr: 0.3, pullback_bars: 10, sl_buffer_atr: 0.1 },
  vote(ctx, p): Vote {
    const dir = String(p?.model ?? "G") === "trend" ? emaTrend(ctx) : structureTrend(ctx);
    return { dir, reason: dir ? `setup trend ${dir === 1 ? "up" : "down"}` : undefined };
  },
  setup(ctx, p: Params): Setup | null {
    return String(p.model) === "trend" ? modelTrend(ctx, p) : modelG(ctx, p);
  },
};
