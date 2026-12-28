// BTCUSD backtest that replays the live scanner candle by candle: the same evaluation (btc_engine.ts),
// the same one-open-trade-per-setup rule and the same stop-first exit (btc_rules.ts). No database, no clock.
import type { Candles } from "../engine/types.ts";
import { BTC_FRAMES, evaluateBtcSetup, type SetupKind } from "./btc_engine.ts";
import { resolveBtcTradeExit, type Check } from "./btc_rules.ts";

/** Costs in price units (USD per BTC) and as a fee rate per side. BiQuote OHLC has no spread, so these are assumptions. */
export type BtcCosts = { spread: number; slippage: number; feeRate: number };
export const NO_COSTS: BtcCosts = { spread: 0, slippage: 0, feeRate: 0 };

export type BtcTrade = {
  kind: SetupKind; direction: "buy" | "sell";
  signal_candle: string; opened_at: string; closed_at: string | null;
  entry: number; sl: number; tp: number; risk: number; rr: number;
  outcome: "TP_HIT" | "SL_HIT" | "OPEN_AT_END"; exit: number;
  /** R as the live scanner records it (+rr at TP, -1 at SL; open trades valued at the last close). */
  r: number;
  /** R after the cost model: half spread and fees on both sides, slippage on the entry and on stop exits. */
  r_net: number;
  checks: Check[];
};
export type BtcBacktest = { kind: SetupKind; trades: BtcTrade[]; candles: number; judged: number; tooShort: number; complete: number; from: string | null; to: string | null };

/** Candles of `c` that closed at or before `closeAt`. */
function upTo(c: Candles, closeAt: number): Candles {
  let n = c.t.length;
  while (n > 0 && c.t[n - 1] + c.ms > closeAt) n--;
  return { ...c, t: c.t.slice(0, n), o: c.o.slice(0, n), h: c.h.slice(0, n), l: c.l.slice(0, n), c: c.c.slice(0, n), v: c.v.slice(0, n), sp: c.sp.slice(0, n) };
}

function net(t: { direction: "buy" | "sell"; entry: number; exit: number; risk: number }, stopExit: boolean, k: BtcCosts) {
  const d = t.direction === "buy" ? 1 : -1;
  const entry = t.entry + d * (k.spread / 2 + k.slippage);
  const exit = t.exit - d * (k.spread / 2 + (stopExit ? k.slippage : 0));
  const fees = k.feeRate * (Math.abs(entry) + Math.abs(exit));
  return (d * (exit - entry) - fees) / t.risk;
}

/**
 * @param data   candles of the three frames of this setup (see BTC_FRAMES), BiQuote only
 * @param from   first entry candle to judge (ms); earlier candles only warm up the analysis
 */
export function backtestBtc(kind: SetupKind, data: { entry: Candles; setup: Candles; context: Candles }, params: Record<string, unknown>, atrPeriod: number, costs: BtcCosts = NO_COSTS, from = -Infinity, to = Infinity): BtcBacktest {
  const { entry } = data;
  if (entry.tf !== BTC_FRAMES[kind].entry || data.setup.tf !== BTC_FRAMES[kind].setup || data.context.tf !== BTC_FRAMES[kind].context) {
    throw new Error(`${kind} needs ${Object.values(BTC_FRAMES[kind]).join("/")} candles`);
  }
  const trades: BtcTrade[] = [];
  let open: (Omit<BtcTrade, "closed_at" | "outcome" | "exit" | "r" | "r_net"> & { index: number }) | null = null;
  let judged = 0, tooShort = 0, complete = 0, first: number | null = null, last: number | null = null;
  for (let i = 0; i < entry.t.length; i++) {
    const t = entry.t[i], closeAt = t + entry.ms;
    if (t < from || closeAt > to) continue;
    first ??= t; last = t;
    // 1. Follow the open trade first, as the live tick does, from the candle after its signal.
    if (open && i > open.index) {
      const hit = resolveBtcTradeExit(open.direction, open.sl, open.tp, { h: entry.h[i], l: entry.l[i] });
      if (hit) {
        const exit = hit === "SL_HIT" ? open.sl : open.tp;
        // closed_at is the open time of the candle that reached the level, as the live monitor records it
        const done = { ...strip(open), closed_at: new Date(t).toISOString(), outcome: hit, exit, r: hit === "TP_HIT" ? open.rr : -1 };
        trades.push({ ...done, r_net: net(done, hit === "SL_HIT", costs) });
        open = null;
      }
    }
    // 2. Judge this closed candle with only the candles that existed when it closed.
    const result = evaluateBtcSetup(upTo(entry, closeAt), upTo(data.setup, closeAt), upTo(data.context, closeAt), params, atrPeriod, kind);
    if (!result) { tooShort++; continue; }
    judged++;
    if (!result.setup) continue;
    complete++;
    if (open) continue; // one open trade per setup, like btc_research_trades
    const s = result.setup;
    open = { kind, direction: s.direction, signal_candle: s.candle, opened_at: new Date(closeAt).toISOString(), entry: s.entry, sl: s.sl, tp: s.tp, risk: s.risk, rr: s.rr, checks: s.checks, index: i };
  }
  if (open && last !== null) {
    const i = entry.t.indexOf(last), d = open.direction === "buy" ? 1 : -1, exit = entry.c[i];
    const done = { ...strip(open), closed_at: null, outcome: "OPEN_AT_END" as const, exit, r: d * (exit - open.entry) / open.risk };
    trades.push({ ...done, r_net: net(done, false, costs) });
  }
  return { kind, trades, candles: entry.t.length, judged, tooShort, complete, from: first === null ? null : new Date(first).toISOString(), to: last === null ? null : new Date(last + entry.ms).toISOString() };
}

function strip<T extends { index?: number }>(x: T): Omit<T, "index"> {
  const { index: _index, ...rest } = x;
  return rest;
}

/** Totals in the shape asked for in reports: trades, wins, losses, breakeven, win rate, gross profit/loss, net, drawdown, PF, average R. */
export function summarizeBtc(trades: BtcTrade[], field: "r" | "r_net" = "r") {
  const closed = trades.filter((t) => t.outcome !== "OPEN_AT_END");
  const rs = closed.map((t) => t[field]);
  const wins = rs.filter((r) => r > 0.05).length, losses = rs.filter((r) => r < -0.05).length;
  const grossProfit = rs.filter((r) => r > 0).reduce((a, b) => a + b, 0), grossLoss = -rs.filter((r) => r < 0).reduce((a, b) => a + b, 0);
  let equity = 0, peak = 0, maxDrawdown = 0;
  for (const r of rs) { equity += r; peak = Math.max(peak, equity); maxDrawdown = Math.max(maxDrawdown, peak - equity); }
  const round = (x: number) => Math.round(x * 100) / 100;
  return {
    trades: closed.length, open: trades.length - closed.length, wins, losses, breakeven: closed.length - wins - losses,
    win_rate: closed.length ? round((100 * wins) / closed.length) : null,
    gross_profit_r: round(grossProfit), gross_loss_r: round(grossLoss), net_r: round(grossProfit - grossLoss),
    max_drawdown_r: round(maxDrawdown), profit_factor: grossLoss > 0 ? round(grossProfit / grossLoss) : null,
    average_r: closed.length ? round((grossProfit - grossLoss) / closed.length) : null,
  };
}
