// Technical indicators never create a trade by themselves: they only vote (EMA 20/50, RSI, MACD).
import type { Vote } from "../types.ts";
import { finite, type Strategy } from "./common.ts";

export const technical: Strategy = {
  key: "technical",
  primary: false,
  defaults: { rsi_low: 45, rsi_high: 70 },
  vote(ctx, p): Vote {
    if (ctx.s < 0) return { dir: 0 };
    const fast = ctx.S.ema20[ctx.s];
    const slow = ctx.S.ema50[ctx.s];
    const r = ctx.E.rsi[ctx.i];
    const m = ctx.E.macd[ctx.i];
    if (!finite(fast, slow, r, m)) return { dir: 0 };
    const low = Number(p.rsi_low);
    const high = Number(p.rsi_high);
    if (fast > slow && r >= low && r <= high && m > 0) return { dir: 1, reason: "EMA 20 > 50, RSI and MACD up" };
    if (fast < slow && r <= 100 - low && r >= 100 - high && m < 0) return { dir: -1, reason: "EMA 20 < 50, RSI and MACD down" };
    return { dir: 0 };
  },
};
