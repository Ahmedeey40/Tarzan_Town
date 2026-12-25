// Prints a backtest report on the local 2017 data: every stream, rejections, timing.
import { newState, runSegment } from "../engine/backtest.ts";
import { report } from "../engine/metrics.ts";
import { frames, loadCsv, SETTINGS } from "./helpers.ts";

const m5 = loadCsv(Deno.env.get("XAU_CSV") ?? "/home/claude/enginework/xau_2017_m5.csv");
const data = frames(m5);
const strategies = (Deno.args[0] ?? "ict,smc,amd,sr,price_action,technical").split(",");
const mode = (Deno.args[1] ?? "min") as "min" | "strict";
const started = performance.now();
const out = runSegment({
  entry: data.M5, setup: data.H1, context: data.H4, from: data.M5.t[0], to: Infinity, strategies, params: {},
  settings: { ...SETTINGS, consensus: { mode, min_agree: 3 } }, news: [],
  costs: { spread: null, minSpread: 0.15, slippage: 0.03, moveToBreakeven: true }, maxHoldHours: 24, final: true, state: newState(),
});
const ms = performance.now() - started;
const rows = out.trades.map((t) => ({
  stream: t.position.stream, direction: (t.position.dir === 1 ? "buy" : "sell") as "buy" | "sell",
  opened_at: new Date(t.position.filledAt ?? t.position.createdAt).toISOString(), closed_at: new Date(t.closedAt).toISOString(),
  outcome: t.outcome, r_multiple: t.r, session: t.position.session,
}));
const r = report(rows, {});
console.log(`${m5.t.length} M5 candles in ${ms.toFixed(0)} ms`);
console.log("stream          trades  win%   PF    totalR  expR    maxDD  streak");
for (const [k, s] of Object.entries(r.streams)) {
  console.log(`${k.padEnd(15)} ${String(s.trades).padStart(6)} ${String(s.win_rate).padStart(5)} ${String(s.profit_factor).padStart(5)} ${String(s.total_r).padStart(8)} ${String(s.expectancy_r).padStart(6)} ${String(s.max_drawdown_r).padStart(7)} ${String(s.longest_losing_streak).padStart(6)}`);
}
console.log("by session (headline):", Object.fromEntries(Object.entries(r.by_session).map(([k, v]) => [k, `${v.trades}t ${v.total_r}R`])));
console.log("outcomes:", r.by_outcome);
console.log("counts:", out.state.counts);
