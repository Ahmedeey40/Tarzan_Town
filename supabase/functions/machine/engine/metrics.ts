// Backtest statistics in R (multiples of the risk of each trade).

export interface TradeLike {
  stream: string;
  direction: "buy" | "sell";
  opened_at: string;
  closed_at: string | null;
  outcome: string;
  r_multiple: number;
  session: string | null;
  /** Distance from entry to stop in USD (per ounce), to show results in money as well as R. */
  risk?: number;
  /** RR the strategy planned: distance to its final target (TP3, else TP2) divided by the risk. */
  target_r?: number;
}

export interface Summary {
  trades: number;
  win_rate: number;
  profit_factor: number | null;
  total_r: number;
  expectancy_r: number;
  risk_reward_ratio: number | null;
  /** Average RR the strategy offered to its final target (null when the trades carry no targets). */
  planned_rr: number | null;
  max_drawdown_r: number;
  wins: number;
  losses: number;
  breakeven: number;
  longest_losing_streak: number;
  avg_hold_minutes: number;
  /** Sum of the price moves won or lost, in USD per ounce (1 lot of 100 oz = x100). */
  total_usd: number | null;
  avg_win_r: number;
  avg_loss_r: number;
  longest_winning_streak: number;
  /** Trades that reached each target (a TP2 trade also reached TP1), and full stops before any target. */
  tp1_hits: number;
  tp2_hits: number;
  tp3_hits: number;
  sl_hits: number;
}

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

export function summarize(trades: TradeLike[]): Summary {
  let wins = 0;
  let losses = 0;
  let even = 0;
  let gross = 0;
  let pain = 0;
  let equity = 0;
  let peak = 0;
  let drawdown = 0;
  let streak = 0;
  let worst = 0;
  let hold = 0;
  let held = 0;
  let usd = 0;
  let hasPriceRisk = true;
  let winStreak = 0;
  let bestStreak = 0;
  const hits = { tp1: 0, tp2: 0, tp3: 0, sl: 0 };
  let planned = 0, plannedN = 0;
  for (const trade of trades) {
    const r = trade.r_multiple;
    if (typeof trade.target_r === "number" && Number.isFinite(trade.target_r)) { planned += trade.target_r; plannedN++; }
    if (trade.risk === undefined) hasPriceRisk = false;
    else usd += r * trade.risk;
    if (["tp1", "tp2", "tp3"].includes(trade.outcome)) hits.tp1++;
    if (["tp2", "tp3"].includes(trade.outcome)) hits.tp2++;
    if (trade.outcome === "tp3") hits.tp3++;
    if (trade.outcome === "sl") hits.sl++;
    if (r > 0.02) {
      wins++;
      gross += r;
      streak = 0;
      winStreak++;
      bestStreak = Math.max(bestStreak, winStreak);
    } else if (r < -0.02) {
      losses++;
      pain += -r;
      streak++;
      winStreak = 0;
      worst = Math.max(worst, streak);
    } else even++;
    equity += r;
    peak = Math.max(peak, equity);
    drawdown = Math.max(drawdown, peak - equity);
    if (trade.closed_at) {
      hold += (Date.parse(trade.closed_at) - Date.parse(trade.opened_at)) / 60_000;
      held++;
    }
  }
  const n = trades.length;
  return {
    trades: n,
    win_rate: n ? round((wins / n) * 100, 1) : 0,
    profit_factor: pain > 0 ? round(gross / pain) : gross > 0 ? null : 0,
    total_r: round(equity),
    expectancy_r: n ? round(equity / n, 3) : 0,
    risk_reward_ratio: losses ? round((wins ? gross / wins : 0) / (pain / losses), 2) : null,
    planned_rr: plannedN ? round(planned / plannedN, 2) : null,
    max_drawdown_r: round(drawdown),
    wins, losses, breakeven: even,
    longest_losing_streak: worst,
    avg_hold_minutes: held ? Math.round(hold / held) : 0,
    total_usd: hasPriceRisk ? round(usd) : null,
    avg_win_r: wins ? round(gross / wins, 3) : 0,
    avg_loss_r: losses ? round(-pain / losses, 3) : 0,
    longest_winning_streak: bestStreak,
    tp1_hits: hits.tp1, tp2_hits: hits.tp2, tp3_hits: hits.tp3, sl_hits: hits.sl,
  };
}

function groupBy(trades: TradeLike[], key: (trade: TradeLike) => string) {
  const out: Record<string, Summary> = {};
  const groups = new Map<string, TradeLike[]>();
  for (const trade of trades) {
    const k = key(trade);
    groups.set(k, [...(groups.get(k) ?? []), trade]);
  }
  for (const [k, list] of groups) out[k] = summarize(list);
  return out;
}

export function equityCurve(trades: TradeLike[], points = 200): { t: string; r: number }[] {
  const out: { t: string; r: number }[] = [];
  let equity = 0;
  const every = Math.max(1, Math.ceil(trades.length / points));
  trades.forEach((trade, index) => {
    equity += trade.r_multiple;
    if (index % every === 0 || index === trades.length - 1) out.push({ t: trade.closed_at ?? trade.opened_at, r: round(equity) });
  });
  return out;
}

/** Full report for a finished job: the headline stream first, then every stream on its own. */
export function report(trades: TradeLike[], extra: Record<string, unknown>, expected: string[] = []) {
  const sorted = [...trades].sort((a, b) => a.opened_at.localeCompare(b.opened_at));
  const streams = groupBy(sorted, (t) => t.stream);
  for (const key of expected) if (!streams[key]) streams[key] = summarize([]);
  const preferred = expected.find((key) => (streams[key]?.trades ?? 0) > 0) ?? expected[0];
  const headline = preferred ?? Object.keys(streams).find((key) => (streams[key]?.trades ?? 0) > 0) ?? Object.keys(streams)[0] ?? "consensus";
  // With several timeframes the first expected stream ("consensus · M5") leads.
  const main = sorted.filter((t) => t.stream === headline);
  const s = summarize(main);
  return {
    trades: s.trades,
    win_rate: s.win_rate,
    profit_factor: s.profit_factor,
    total_r: s.total_r,
    max_drawdown_r: s.max_drawdown_r,
    expectancy_r: s.expectancy_r,
    headline,
    summary: s,
    streams,
    by_session: groupBy(main, (t) => t.session || "off"),
    by_direction: groupBy(main, (t) => t.direction),
    by_month: groupBy(main, (t) => t.opened_at.slice(0, 7)),
    by_year: groupBy(main, (t) => t.opened_at.slice(0, 4)),
    // Stability: the same rules on the first 70% of the trades and on the last 30% (rules are not fitted to either part).
    split: main.length >= 10 ? { first_70: summarize(main.slice(0, Math.floor(main.length * 0.7))), last_30: summarize(main.slice(Math.floor(main.length * 0.7))) } : null,
    by_outcome: Object.fromEntries(Object.entries(groupBy(main, (t) => t.outcome)).map(([k, v]) => [k, v.trades])),
    equity: Object.fromEntries(Object.keys(streams).map((k) => [k, equityCurve(sorted.filter((t) => t.stream === k))])),
    ...extra,
  };
}
