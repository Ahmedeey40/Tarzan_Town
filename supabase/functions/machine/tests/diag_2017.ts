// Same replay with different costs and entry timeframes, to see how much of the result is spread.
import { newState, runSegment } from "../engine/backtest.ts";
import { summarize } from "../engine/metrics.ts";
import { frames, loadCsv, SETTINGS } from "./helpers.ts";

const m5 = loadCsv("/home/claude/enginework/xau_2017_m5.csv");
const f = frames(m5);
const strategies = ["ict", "smc", "amd", "sr", "price_action", "technical"];
const setups: Record<string, [typeof f.M5, typeof f.M5, typeof f.M5]> = { M5: [f.M5, f.H1, f.H4], M15: [f.M15, f.H1, f.H4], H1: [f.H1, f.H4, f.D1] };
for (const tf of ["M5", "M15", "H1"]) {
  for (const [label, costs] of [["no costs", { spread: 0, minSpread: 0, slippage: 0, moveToBreakeven: true }], ["real spread", { spread: null, minSpread: 0.15, slippage: 0.03, moveToBreakeven: true }]] as const) {
    const [e, s, c] = setups[tf];
    const out = runSegment({ entry: e, setup: s, context: c, from: e.t[0], to: Infinity, strategies, params: {}, settings: { ...SETTINGS, consensus: { mode: "min", min_agree: 3 } }, news: [], costs, maxHoldHours: tf === "H1" ? 120 : 24, final: true, state: newState() });
    const byStream = new Map<string, typeof out.trades>();
    for (const t of out.trades) byStream.set(t.position.stream, [...(byStream.get(t.position.stream) ?? []), t]);
    const line = [...byStream].map(([k, list]) => {
      const s = summarize(list.map((t) => ({ stream: k, direction: "buy", opened_at: "", closed_at: null, outcome: t.outcome, r_multiple: t.r, session: "" })));
      const risk = list.reduce((a, t) => a + Math.abs(t.position.fill - t.position.sl0), 0) / list.length;
      return `${k}:${s.trades}t ${s.win_rate}% PF${s.profit_factor} ${s.expectancy_r}R/t risk$${risk.toFixed(2)}`;
    }).join(" | ");
    console.log(`${tf} ${label}: ${line}`);
  }
}
const spreads = m5.sp.filter((x) => x > 0);
spreads.sort((a, b) => a - b);
console.log(`spread in data: median $${spreads[spreads.length >> 1].toFixed(3)}, p90 $${spreads[Math.floor(spreads.length * 0.9)].toFixed(3)}`);
