// Price action: with the setup-timeframe trend (close vs EMA 50, EMA rising), a rejection pattern at a pullback low (high).
import { pattern } from "../structure.ts";
import { targets } from "../targets.ts";
import type { Ctx } from "../context.ts";
import type { Params, Setup, Vote } from "../types.ts";
import { atrE, finite, fmt, num, type Strategy } from "./common.ts";

function trend(ctx: Ctx): -1 | 0 | 1 {
  const s = ctx.s;
  if (s < 5) return 0;
  const e = ctx.S.ema50;
  if (!finite(e[s], e[s - 5])) return 0;
  const close = ctx.S.c.c[s];
  if (close > e[s] && e[s] > e[s - 5]) return 1;
  if (close < e[s] && e[s] < e[s - 5]) return -1;
  return 0;
}

export const priceAction: Strategy = {
  key: "price_action",
  primary: true,
  defaults: { pullback_bars: 10, sl_buffer_atr: 0.1 },
  vote(ctx): Vote {
    const dir = trend(ctx);
    return { dir, reason: dir ? `setup EMA trend ${dir === 1 ? "up" : "down"}` : undefined };
  },
  setup(ctx, p: Params): Setup | null {
    const dir = trend(ctx);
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
  },
};
