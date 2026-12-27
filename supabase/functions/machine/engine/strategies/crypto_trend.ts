// Generic 24/7 crypto trend-pullback setup. It deliberately avoids FX sessions/news assumptions.
// Used for research candidates only; it does not execute orders or publish customer signals.
import type { Ctx } from "../context.ts";
import type { Params } from "../types.ts";
import type { FixedSetup } from "../trade.ts";
import { finite, type Strategy } from "./common.ts";

const n = (p: Params, key: string, fallback: number) => Number.isFinite(Number(p[key])) ? Number(p[key]) : fallback;

export function cryptoTrendSetup(ctx: Ctx, p: Params): FixedSetup | null {
  const i = ctx.i, s = ctx.s, x = ctx.cx, e = ctx.E, h = ctx.S, c = ctx.C;
  if (i < 60 || s < 50 || x < 20) return null;
  const atr = e.atr[i], fast = e.ema20[i], slow = e.ema50[i], rsi = e.rsi[i], macd = e.macd[i];
  const hFast = h.ema20[s], hSlow = h.ema50[s], cFast = c.ema20[x], cSlow = c.ema50[x];
  if (!finite(atr, fast, slow, rsi, macd, hFast, hSlow, cFast, cSlow) || atr <= 0) return null;

  const candles = e.c;
  const lookback = Math.max(2, Math.min(8, Math.floor(n(p, "pullback_lookback", 4))));
  const touchAtr = n(p, "pullback_atr", 0.25);
  const minRsi = n(p, "rsi_min", 48);
  const maxRsi = n(p, "rsi_max", 68);
  const stopAtr = n(p, "stop_buffer_atr", 0.2);
  const minStopAtr = n(p, "min_stop_atr", 0.5);
  const maxStopAtr = n(p, "max_stop_atr", 2.2);
  const dir = fast > slow && hFast > hSlow && cFast > cSlow && macd > 0 && rsi >= minRsi && rsi <= maxRsi ? 1
    : fast < slow && hFast < hSlow && cFast < cSlow && macd < 0 && rsi >= 100 - maxRsi && rsi <= 100 - minRsi ? -1 : 0;
  if (!dir) return null;

  let touched = false;
  for (let k = Math.max(1, i - lookback + 1); k <= i; k++) {
    const distance = dir === 1 ? Math.abs(candles.l[k] - e.ema20[k]) : Math.abs(candles.h[k] - e.ema20[k]);
    if (Number.isFinite(distance) && distance <= touchAtr * e.atr[k]) touched = true;
  }
  if (!touched) return null;
  if (dir === 1 ? !(candles.c[i] > candles.o[i] && candles.c[i] > fast) : !(candles.c[i] < candles.o[i] && candles.c[i] < fast)) return null;

  let extreme = dir === 1 ? Infinity : -Infinity;
  for (let k = Math.max(0, i - 5); k <= i; k++) extreme = dir === 1 ? Math.min(extreme, candles.l[k]) : Math.max(extreme, candles.h[k]);
  const entry = candles.c[i];
  const sl = extreme - dir * stopAtr * atr;
  const risk = dir * (entry - sl);
  if (!(risk > 0) || risk / atr < minStopAtr || risk / atr > maxStopAtr) return null;
  const rr = n(p, "target_r", 2.5);
  return {
    strategy: "crypto_trend", dir: dir as 1 | -1, type: "market", entry, sl,
    tp1: entry + dir * rr * risk, tp2: entry + dir * (rr + 0.001) * risk, tp3: null,
    trigger: entry, expiryBars: 1, fixedRR: rr,
    reasons: ["24/7 crypto trend alignment: M5/M15 entry, H1 setup, H4 context", "EMA20 pullback and directional candle confirmation", `RSI ${rsi.toFixed(1)} with MACD trend confirmation`, `target ${rr}R`],
  };
}

export const cryptoTrend: Strategy = {
  key: "crypto_trend",
  primary: true,
  defaults: { pullback_lookback: 4, pullback_atr: 0.25, rsi_min: 48, rsi_max: 68, stop_buffer_atr: 0.2, min_stop_atr: 0.5, max_stop_atr: 2.2, target_r: 2.5 },
  vote: () => ({ dir: 0 }),
  setup: cryptoTrendSetup,
};
