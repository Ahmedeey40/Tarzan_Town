import { summarize, type TradeLike } from "../engine/metrics.ts";
import { assert } from "./assert.ts";

const sample: TradeLike[] = [
  { stream:"crypto_trend", direction:"buy", opened_at:"2026-12-01T00:00:00Z", closed_at:"2026-12-01T01:00:00Z", outcome:"tp1", r_multiple:2, session:null, risk:100 },
  { stream:"crypto_trend", direction:"sell", opened_at:"2026-12-02T00:00:00Z", closed_at:"2026-12-02T01:00:00Z", outcome:"sl", r_multiple:-1, session:null, risk:100 },
  { stream:"crypto_trend", direction:"buy", opened_at:"2026-12-03T00:00:00Z", closed_at:"2026-12-03T01:00:00Z", outcome:"tp1", r_multiple:1, session:null, risk:100 },
];

Deno.test("Backtest report calculates win rate, PF, expectancy, drawdown and average R:R", () => {
  const result = summarize(sample);
  assert(result.trades === 3, "three trades counted");
  assert(result.win_rate === 66.7, "win rate is percentage of all trades");
  assert(result.profit_factor === 3, "gross wins divided by gross losses");
  assert(result.expectancy_r === 0.667, "expectancy is mean R per trade");
  assert(result.max_drawdown_r === 1, "peak-to-trough drawdown is measured in R");
  assert(result.risk_reward_ratio === 1.5, "average win R divided by average loss magnitude");
});
