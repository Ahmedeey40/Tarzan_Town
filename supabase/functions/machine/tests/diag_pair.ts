import { newState, runSegment } from "../engine/backtest.ts";
import { frames, loadCsv, SETTINGS } from "./helpers.ts";
const f = frames(loadCsv("/home/claude/enginework/xau_2017_m5.csv"));
const go = (costs: { spread: number | null; minSpread: number; slippage: number; moveToBreakeven: boolean }) =>
  runSegment({ entry: f.H1, setup: f.H4, context: f.D1, from: f.H1.t[0], to: Infinity, strategies: ["price_action"], params: {}, settings: SETTINGS, news: [], costs, maxHoldHours: 120, final: true, state: newState() }).trades;
const a = go({ spread: 0, minSpread: 0, slippage: 0, moveToBreakeven: true });
const b = go({ spread: null, minSpread: 0.15, slippage: 0.03, moveToBreakeven: true });
for (let k = 0; k < Math.min(a.length, b.length, 34); k++) {
  const x = a[k], y = b[k];
  console.log(new Date(x.position.createdAt).toISOString().slice(0, 16), x.position.dir, "fill", x.position.fill.toFixed(2), y.position.fill.toFixed(2), "sl", x.position.sl0.toFixed(2), "risk", (x.position.dir * (x.position.fill - x.position.sl0)).toFixed(2), (y.position.dir * (y.position.fill - y.position.sl0)).toFixed(2), "R", x.r, y.r, x.outcome, y.outcome);
}
