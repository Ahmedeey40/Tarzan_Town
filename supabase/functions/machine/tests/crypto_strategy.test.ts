import { cryptoTrendSetup } from "../engine/strategies/crypto_trend.ts";
import { minutesToWeeklyClose, type Ctx } from "../engine/context.ts";
import type { Candles } from "../engine/types.ts";
import { assert } from "./assert.ts";

function fixture(direction: 1 | -1): Ctx {
  const size = 100;
  const open = Array(size).fill(direction === 1 ? 101 : 99);
  const close = Array(size).fill(direction === 1 ? 101.2 : 98.8);
  const high = Array(size).fill(direction === 1 ? 101.5 : 99.2);
  const low = Array(size).fill(direction === 1 ? 100.8 : 98.5);
  const i = 80;
  if (direction === 1) { open[i] = 101.1; close[i] = 102; high[i] = 102.2; low[i] = 100.95; }
  else { open[i] = 98.9; close[i] = 98; high[i] = 99.05; low[i] = 97.8; }
  const candles: Candles = {
    tf: "M5", ms: 300_000, t: Array.from({length:size},(_,k)=>k*300_000),
    o: open, h: high, l: low, c: close, v: Array(size).fill(10), sp: Array(size).fill(0),
  };
  const arr = (v: number) => Array(size).fill(v);
  const entry = { c: candles, atr: arr(1), ema20: arr(direction === 1 ? 101 : 99), ema50: arr(100), rsi: arr(direction === 1 ? 55 : 45), macd: arr(direction === 1 ? 0.3 : -0.3) };
  const higher = (tf: "H1" | "H4") => ({
    c: { ...candles, tf, ms: tf === "H1" ? 3_600_000 : 14_400_000 },
    ema20: arr(direction === 1 ? 101 : 99), ema50: arr(100),
  });
  return { i, s: 60, cx: 30, E: entry, S: higher("H1"), C: higher("H4") } as unknown as Ctx;
}

Deno.test("Crypto trend strategy creates a bullish multi-timeframe pullback setup", () => {
  const setup = cryptoTrendSetup(fixture(1), {});
  assert(Boolean(setup), "expected a bullish setup");
  assert(setup!.dir === 1 && setup!.entry > setup!.sl && setup!.tp1 > setup!.entry, "bullish levels must be ordered");
  assert(setup!.fixedRR === 2.5, "default target must be 2.5R");
});

Deno.test("Crypto trend strategy creates a bearish multi-timeframe pullback setup", () => {
  const setup = cryptoTrendSetup(fixture(-1), {});
  assert(Boolean(setup), "expected a bearish setup");
  assert(setup!.dir === -1 && setup!.entry < setup!.sl && setup!.tp1 < setup!.entry, "bearish levels must be ordered");
});

Deno.test("Crypto trend strategy rejects mixed timeframe trends", () => {
  const ctx = fixture(1);
  ctx.C.ema20[ctx.cx] = 99;
  ctx.C.ema50[ctx.cx] = 100;
  assert(cryptoTrendSetup(ctx, {}) === null, "mixed H4 trend must reject the setup");
});

Deno.test("24/7 crypto simulation does not force a weekly market close", () => {
  const settings = { market_hours: { close_day: -1, close_time: "23:59" } } as Ctx["settings"];
  assert(minutesToWeeklyClose(settings, 5, 23 * 60 + 50) === Infinity, "continuous market must not be closed before weekend");
});
