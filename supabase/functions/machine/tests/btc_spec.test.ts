// BTCUSD setup: history, look-ahead, independence of the two setups, data source and what leaves the machine.
// The single-condition cases (each of the 7 + 7 checks) are in btc_setup.test.ts.
import type { Candles, TF } from "../engine/types.ts";
import { TF_MS } from "../engine/types.ts";
import { BTC_FRAMES, BTC_MIN_HISTORY, evaluateBtcSetup, type SetupKind } from "../lib/btc_engine.ts";
import { backtestBtc, summarizeBtc } from "../lib/btc_backtest.ts";
import { assert, assertEquals } from "./assert.ts";

const START = Date.UTC(2026, 10, 1);
/** Deterministic BTC-like candles (seeded random walk with trends), every frame built from the same M5 path. */
function market(m5Count: number, seed = 7): Record<TF, Candles> {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const t: number[] = [], o: number[] = [], h: number[] = [], l: number[] = [], c: number[] = [];
  let price = 48000;
  for (let i = 0; i < m5Count; i++) {
    const drift = Math.sin(i / 400) * 15; // slow trends, so both setups occur (3 Day Trade and 49 Scalp trades with seed 7)
    const open = price, close = Math.max(1000, open + drift + (rnd() - 0.5) * 120);
    t.push(START + i * TF_MS.M5); o.push(open); c.push(close);
    h.push(Math.max(open, close) + rnd() * 60); l.push(Math.min(open, close) - rnd() * 60);
    price = close;
  }
  const m5: Candles = { tf: "M5", ms: TF_MS.M5, t, o, h, l, c, v: t.map(() => 1), sp: t.map(() => 0) };
  const group = (tf: TF): Candles => {
    const ms = TF_MS[tf], out: Candles = { tf, ms, t: [], o: [], h: [], l: [], c: [], v: [], sp: [] };
    for (let i = 0; i < m5.t.length; i++) {
      const b = Math.floor(m5.t[i] / ms) * ms;
      if (out.t.at(-1) !== b) { out.t.push(b); out.o.push(m5.o[i]); out.h.push(m5.h[i]); out.l.push(m5.l[i]); out.c.push(m5.c[i]); out.v.push(1); out.sp.push(0); }
      else { const k = out.t.length - 1; out.h[k] = Math.max(out.h[k], m5.h[i]); out.l[k] = Math.min(out.l[k], m5.l[i]); out.c[k] = m5.c[i]; }
    }
    // keep only complete candles
    while (out.t.length && out.t.at(-1)! + ms > m5.t.at(-1)! + TF_MS.M5) { out.t.pop(); out.o.pop(); out.h.pop(); out.l.pop(); out.c.pop(); out.v.pop(); out.sp.pop(); }
    return out;
  };
  return { M1: m5, M5: m5, M15: group("M15"), M30: group("M30"), H1: group("H1"), H4: group("H4"), D1: group("D1") } as Record<TF, Candles>;
}
const cut = (c: Candles, n: number): Candles => ({ ...c, t: c.t.slice(0, n), o: c.o.slice(0, n), h: c.h.slice(0, n), l: c.l.slice(0, n), c: c.c.slice(0, n), v: c.v.slice(0, n), sp: c.sp.slice(0, n) });
const frames = (m: Record<TF, Candles>, kind: SetupKind) => ({ entry: m[BTC_FRAMES[kind].entry], setup: m[BTC_FRAMES[kind].setup], context: m[BTC_FRAMES[kind].context] });
const DATA = market(12 * 24 * 25); // 25 days of M5
const P = {};

Deno.test("insufficient candle history gives no verdict and no trade", () => {
  for (const kind of ["day_trade", "scalp"] as SetupKind[]) {
    const f = frames(DATA, kind), need = BTC_MIN_HISTORY[kind];
    assertEquals(evaluateBtcSetup(cut(f.entry, need.entry), f.setup, f.context, P, 14, kind), null, `${kind}: too few entry candles`);
    const tiny = { entry: cut(f.entry, need.entry + 5), setup: cut(f.setup, 3), context: cut(f.context, 3) };
    assertEquals(backtestBtc(kind, tiny, P, 14).trades.length, 0, `${kind}: no trade without history`);
  }
});

Deno.test("a candle is judged only with candles that had closed: later data changes nothing", () => {
  for (const kind of ["day_trade", "scalp"] as SetupKind[]) {
    const f = frames(DATA, kind), n = Math.floor(f.entry.t.length * 0.6);
    const closeAt = f.entry.t[n - 1] + f.entry.ms;
    const known = (c: Candles) => cut(c, c.t.filter((x) => x + c.ms <= closeAt).length);
    const withFuture = evaluateBtcSetup(cut(f.entry, n), f.setup, f.context, P, 14, kind);
    const withoutFuture = evaluateBtcSetup(cut(f.entry, n), known(f.setup), known(f.context), P, 14, kind);
    assertEquals(withFuture, withoutFuture, `${kind}: future higher-timeframe candles leaked in`);
  }
});

Deno.test("backtest: trades of a shorter test are the same trades in a longer test (no look-ahead)", () => {
  for (const kind of ["day_trade", "scalp"] as SetupKind[]) {
    const full = backtestBtc(kind, frames(DATA, kind), P, 14);
    const half = DATA.M5.t.length / 2, endAt = DATA.M5.t[half];
    const short = backtestBtc(kind, frames(DATA, kind), P, 14, undefined, -Infinity, endAt);
    const closedEarly = (x: typeof full.trades) => x.filter((t) => t.closed_at !== null && Date.parse(t.closed_at) < endAt - TF_MS.H1);
    assertEquals(closedEarly(short.trades), closedEarly(full.trades), `${kind}: an earlier result changed when later candles were added`);
  }
});

Deno.test("backtest replays every check: each trade passed 7/7 and costs only lower R", () => {
  for (const kind of ["day_trade", "scalp"] as SetupKind[]) {
    const gross = backtestBtc(kind, frames(DATA, kind), P, 14);
    const net = backtestBtc(kind, frames(DATA, kind), P, 14, { spread: 20, slippage: 5, feeRate: 0 });
    for (const t of gross.trades) {
      assert(t.checks.length === 7 && t.checks.every((c) => c.ok), `${kind}: trade without 7/7`);
      assert(t.rr <= (kind === "day_trade" ? 3 : 1.5) + 1e-9, `${kind}: target above the cap`);
      assert(t.direction === "buy" ? t.sl < t.entry && t.tp > t.entry : t.sl > t.entry && t.tp < t.entry, `${kind}: levels on the wrong side`);
    }
    assertEquals(gross.trades.length, net.trades.length);
    gross.trades.forEach((t, k) => assert(net.trades[k].r_net < t.r_net + 1e-9, "costs must not raise R"));
    const s = summarizeBtc(gross.trades);
    assertEquals(s.trades, s.wins + s.losses + s.breakeven);
    assert(gross.trades.length > 0, `${kind}: the synthetic market produced no trade, so this test proves nothing`);
  }
});

Deno.test("Day Trade and Scalp borrow nothing from each other", () => {
  // Scalp never reads H4; Day Trade never reads M5.
  assert(!Object.values(BTC_FRAMES.scalp).includes("H4" as never) && !Object.values(BTC_FRAMES.day_trade).includes("M5" as never), "frames overlap");
  const scalp = frames(DATA, "scalp"), n = Math.floor(scalp.entry.t.length * 0.7);
  const a = evaluateBtcSetup(cut(scalp.entry, n), scalp.setup, scalp.context, P, 14, "scalp");
  // Scalp context (H1) only gates history length: changing its prices changes nothing.
  const h1 = scalp.context, shifted = { ...h1, o: h1.o.map((x) => x + 500), h: h1.h.map((x) => x + 500), l: h1.l.map((x) => x + 500), c: h1.c.map((x) => x + 500) };
  assertEquals(evaluateBtcSetup(cut(scalp.entry, n), scalp.setup, shifted, P, 14, "scalp"), a, "scalp used H1 prices");
  const day = frames(DATA, "day_trade"), m = Math.floor(day.entry.t.length * 0.7);
  const labels = (r: ReturnType<typeof evaluateBtcSetup>) => r!.checks.map((c) => c.label);
  assertEquals(labels(evaluateBtcSetup(cut(day.entry, m), day.setup, day.context, P, 14, "day_trade")),
    ["H4 trend alignment", "H1 trend and market structure", "M15 swing breakout", "Breakout retest", "Closed candle confirmation", "Structural stop loss", "Risk/reward and opposing structure"]);
  assertEquals(labels(a), ["M15 directional bias", "M5 liquidity sweep", "Liquidity reclaim", "Closed candle confirmation", "Valid entry confirmation", "Stop behind sweep wick", "Target at opposing liquidity"]);
});

const read = (file: string) => Deno.readTextFile(new URL(file, import.meta.url));

Deno.test("data source: BiQuote only, the instrument switch is required, no Coinbase anywhere", async () => {
  const scanner = await read("../lib/crypto_scanner.ts"), index = await read("../index.ts");
  assert(/instrument\?\.enabled \|\| instrument\.venue!=="biquote"/.test(scanner), "scanner must stop when BTCUSD/BiQuote is disabled");
  assert(/\.eq\("source","biquote"\)/.test(scanner), "trade monitoring must read BiQuote candles only");
  for (const file of ["../index.ts", "../lib/crypto_scanner.ts", "../lib/btc_engine.ts", "../lib/btc_backtest.ts", "../lib/jobs.ts"]) {
    assert(!/coinbase/i.test(await read(file)), `${file} mentions Coinbase`);
  }
  let missing = false;
  try { await read("../lib/coinbase.ts"); } catch { missing = true; }
  assert(missing, "lib/coinbase.ts must be removed");
  assert(!/crypto_trend/.test(index + await read("../lib/jobs.ts")), "the old crypto_trend strategy is still referenced");
});

Deno.test("what subscribers receive is derived: levels and checks, never candles", async () => {
  const scanner = await read("../lib/crypto_scanner.ts");
  const signalRow = /trading_signals"\)\.insert\(\{([\s\S]*?)\}\)/.exec(scanner)?.[1] ?? "";
  const keys = [...signalRow.matchAll(/(\w+):/g)].map((m) => m[1]);
  assertEquals(keys, ["symbol", "direction", "entry", "sl", "tp1", "tp2", "tp3", "status", "created_at", "dedupe_key"], "subscriber signal row fields");
  const analysis = /signal_analysis"\)\.upsert\(\{([\s\S]*?)\}, \{ onConflict/.exec(scanner)?.[1] ?? "";
  assert(analysis.length > 0 && !/\b(o|h|l|c|bars|candles|ohlc)\s*:/.test(analysis), "analysis must not carry candles");
  assert(/execution: false/.test(analysis), "analysis states that nothing is executed");
  assert(!/sendOrder|placeOrder|createOrder|execution_enabled\s*===\s*true/.test(scanner), "no order execution in the BTC scanner");
});
