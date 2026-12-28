// Reproducible BTCUSD backtest on stored BiQuote candles.
// deno run --allow-read tests/btc_backtest_run.ts <folder with M5.csv M15.csv H1.csv H4.csv> [out.json]
// CSV columns: t (ms, candle open, UTC), o, h, l, c, v. Only BiQuote candles belong in the folder.
import type { Candles, TF } from "../engine/types.ts";
import { TF_MS } from "../engine/types.ts";
import { backtestBtc, summarizeBtc, type BtcCosts } from "../lib/btc_backtest.ts";
import { BTC_FRAMES, type SetupKind } from "../lib/btc_engine.ts";

const dir = Deno.args[0];
if (!dir) throw new Error("usage: btc_backtest_run.ts <folder> [out.json]");
const load = async (tf: TF): Promise<Candles> => {
  const rows = (await Deno.readTextFile(`${dir}/${tf}.csv`)).trim().split("\n").slice(1).map((line) => line.split(",").map(Number));
  return { tf, ms: TF_MS[tf], t: rows.map((r) => r[0]), o: rows.map((r) => r[1]), h: rows.map((r) => r[2]), l: rows.map((r) => r[3]), c: rows.map((r) => r[4]), v: rows.map((r) => r[5]), sp: rows.map(() => 0) };
};
const data = { M5: await load("M5"), M15: await load("M15"), H1: await load("H1"), H4: await load("H4") } as Record<TF, Candles>;
// Production parameters (strategy btc_setup, version 1) and Admin ATR period.
const params = { max_stop_atr: 2.5, min_stop_atr: 0.35, stop_buffer_atr: 0.12, retest_tolerance_atr: 0.25 };
const atrPeriod = 14;
// BiQuote gives no bid/ask, so costs are assumptions: USD per BTC (full spread), slippage per market fill, fee per side.
const COSTS: Record<string, BtcCosts> = {
  none: { spread: 0, slippage: 0, feeRate: 0 },
  assumed: { spread: 20, slippage: 5, feeRate: 0 },
  stress: { spread: 40, slippage: 10, feeRate: 0.0005 },
};
const out: Record<string, unknown> = { data: Object.fromEntries(Object.entries(data).map(([tf, c]) => [tf, { candles: c.t.length, from: new Date(c.t[0]).toISOString(), to: new Date(c.t.at(-1)! + c.ms).toISOString() }])) };
for (const kind of ["day_trade", "scalp"] as SetupKind[]) {
  const f = BTC_FRAMES[kind];
  const runs = Object.fromEntries(Object.entries(COSTS).map(([name, costs]) => {
    const r = backtestBtc(kind, { entry: data[f.entry], setup: data[f.setup], context: data[f.context] }, params, atrPeriod, costs);
    return [name, { judged_from: r.from, judged_to: r.to, candles: r.candles, judged: r.judged, too_short: r.tooShort, complete_7_of_7: r.complete, summary: summarizeBtc(r.trades, "r_net"), trades: r.trades }];
  }));
  out[kind] = runs;
  const base = runs.none as { judged: number; too_short: number; complete_7_of_7: number; summary: unknown };
  console.log(kind, "judged", base.judged, "too short", base.too_short, "7/7", base.complete_7_of_7, JSON.stringify(base.summary));
}
if (Deno.args[1]) await Deno.writeTextFile(Deno.args[1], JSON.stringify(out, null, 1));
