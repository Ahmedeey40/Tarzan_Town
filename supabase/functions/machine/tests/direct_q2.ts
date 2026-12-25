// The same job computed directly from the CSV, to compare with what the function stored.
import { newState, runSegment } from "../engine/backtest.ts";
import { frames, loadCsv, SETTINGS } from "./helpers.ts";
const f = frames(loadCsv("/home/claude/enginework/xau_2017_m5.csv"));
const out = runSegment({
  entry: f.M5, setup: f.H1, context: f.H4, from: Date.parse("2017-04-01T00:00:00Z"), to: Date.parse("2017-07-01T00:00:00Z"),
  strategies: ["ict", "smc", "amd", "sr", "price_action", "technical"], params: {}, settings: { ...SETTINGS, consensus: { mode: "strict", min_agree: 3 } }, news: [],
  costs: { spread: null, minSpread: 0.1, slippage: 0.03, moveToBreakeven: true }, maxHoldHours: 24, final: true, state: newState(),
});
const by: Record<string, [number, number]> = {};
for (const t of out.trades) { const k = t.position.stream; by[k] = by[k] ?? [0, 0]; by[k][0]++; by[k][1] += t.r; }
const job = JSON.parse(Deno.readTextFileSync("/tmp/job_streams.json"));
let same = true;
for (const k of new Set([...Object.keys(by), ...Object.keys(job)])) {
  const d = by[k] ?? [0, 0];
  const j = job[k] ?? [0, 0];
  const match = d[0] === j[0] && Math.abs(Math.round(d[1] * 100) / 100 - j[1]) < 0.02;
  if (!match) same = false;
  console.log(k.padEnd(13), "direct", d[0], d[1].toFixed(2), "| function", j[0], j[1], match ? "same" : "DIFFERENT");
}
console.log(same ? "PASS function results equal the direct run" : "FAIL results differ");
