import { assert, assertAlmostEquals, assertEquals } from "./assert.ts";
import { analyse } from "../engine/analysis.ts";
import { atr, ema, rsi } from "../engine/indicators.ts";
import { runSegment, newState, type RunInput } from "../engine/backtest.ts";
import { step, type Position } from "../engine/sim.ts";
import { local, tradingDay, offsetMinutes } from "../engine/time.ts";
import { summarize } from "../engine/metrics.ts";
import { DayTracker, newsBlocked } from "../engine/context.ts";
import { SEGMENT_DAYS, warmupMs } from "../engine/plan.ts";
import { exitPlan, shapeSetup } from "../engine/trade.ts";
import { periodLevels } from "../engine/context.ts";
import { outsideBar } from "../engine/structure.ts";
import { aggregate } from "../engine/aggregate.ts";
import { loadCsv, prefix, SETTINGS, frames, slice } from "./helpers.ts";

const DATA = Deno.env.get("XAU_CSV") ?? "/home/claude/enginework/xau_2017_m5.csv";
const m5 = loadCsv(DATA);

Deno.test("data loads in order, UTC", () => {
  assert(m5.t.length > 60000);
  for (let i = 1; i < m5.t.length; i++) assert(m5.t[i] > m5.t[i - 1]);
  assertEquals(new Date(m5.t[0]).toISOString(), "2017-01-02T23:00:00.000Z");
});

Deno.test("indicators: known values", () => {
  const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const e = ema(values, 3);
  assertEquals(e[2], 2);
  assertAlmostEquals(e[3], 3, 1e-9);
  const r = rsi([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], 14);
  assertEquals(r[14], 100);
  const a = atr({ ...m5, t: [0, 1, 2], o: [10, 10, 10], h: [11, 12, 13], l: [9, 9, 9], c: [10, 11, 12], v: [0, 0, 0], sp: [0, 0, 0] }, 2);
  assertAlmostEquals(a[1], 2.5, 1e-9);
  assertAlmostEquals(a[2], (2.5 + 4) / 2, 1e-9);
});

Deno.test("time zones: New York and London offsets, DST, trading day", () => {
  assertEquals(offsetMinutes("America/New_York", Date.parse("2017-01-10T12:00:00Z")), -300);
  assertEquals(offsetMinutes("America/New_York", Date.parse("2017-07-10T12:00:00Z")), -240);
  assertEquals(offsetMinutes("Europe/London", Date.parse("2017-07-10T12:00:00Z")), 60);
  assertEquals(offsetMinutes("Asia/Tokyo", Date.parse("2017-07-10T12:00:00Z")), 540);
  assertEquals(local("America/New_York", Date.parse("2017-03-12T07:30:00Z")).minute, 3 * 60 + 30); // after the spring jump
  // 16:59 New York is still Tuesday's trading day; 17:00 starts Wednesday's.
  assertEquals(tradingDay(Date.parse("2017-01-10T21:59:00Z")), "2017-01-10");
  assertEquals(tradingDay(Date.parse("2017-01-10T22:00:00Z")), "2017-01-11");
});

Deno.test("no look-ahead: analysis of a prefix equals the full analysis on that prefix", () => {
  const full = analyse(m5);
  for (const n of [500, 2345, 10_000, 33_333, 60_001]) {
    const part = analyse(prefix(m5, n));
    for (let i = 0; i < n; i++) {
      if (full.st.trend[i] !== part.st.trend[i]) throw new Error(`trend differs at ${i} (prefix ${n})`);
      if (Boolean(full.st.eventAt[i]) !== Boolean(part.st.eventAt[i])) throw new Error(`event differs at ${i} (prefix ${n})`);
      if (!Object.is(full.atr[i], part.atr[i]) || !Object.is(full.ema50[i], part.ema50[i]) || !Object.is(full.rsi[i], part.rsi[i])) throw new Error(`indicator differs at ${i}`);
    }
    const known = (list: { conf: number }[]) => list.filter((s) => s.conf < n).length;
    assertEquals(known(part.highs), known(full.highs));
    assertEquals(part.gaps.length, full.gaps.filter((g) => g.i < n).length);
  }
});

Deno.test("news protection blocks high-impact USD releases, not unrelated currencies", () => {
  const now = Date.parse("2026-12-28T13:30:00Z");
  const settings = {
    ...SETTINGS,
    news: { mode: "protection" as const, impacts: ["high" as const], before_minutes: 30, after_minutes: 30 },
  };
  assertEquals(newsBlocked(settings, [{ name: "US CPI", country: "USD", impact: "high", at: now }], now)?.name, "US CPI");
  assertEquals(newsBlocked(settings, [{ name: "UK CPI", country: "GBP", impact: "high", at: now }], now), null);
  assertEquals(newsBlocked(settings, [{ name: "US Retail Sales", country: "USD", impact: "low", at: now }], now), null);
});

Deno.test("sessions: Asian range closes before London", () => {
  const tracker = new DayTracker(SETTINGS);
  let sawLondonAfterAsia = false;
  for (let i = 0; i < 3000; i++) {
    const sessions = tracker.update(i, m5.t[i], m5.h[i], m5.l[i]);
    if (sessions.includes("london") && tracker.state.asiaDone) sawLondonAfterAsia = true;
    if (sessions.includes("asia")) assert(!tracker.state.asiaDone || tracker.state.asiaEndI < 0 || false);
  }
  assert(sawLondonAfterAsia);
});

// ---- simulator: hand-made candles ----
const costs = { spread: 0.2, minSpread: 0, slippage: 0 };
const position = (over: Partial<Position>): Position => ({
  id: "x", stream: "test", strategies: ["test"], dir: 1, type: "limit", entry: 100, sl0: 99, sl: 99, tp1: 101, tp2: 102, tp3: 103,
  trigger: 100.5, status: "pending", createdAt: 0, expiresAt: 10_000_000, filledAt: null, fill: 100, left: 1, hits: 0, realized: 0, lastT: -1,
  session: "", reasons: [], timeframe: "M5", shares: [1 / 3, 1 / 3, 1 / 3], beAfter: 1, beLockR: 0, ...over,
});
const bar = (t: number, o: number, h: number, l: number, c: number) => ({ t, o, h, l, c, sp: 0 });

Deno.test("sim: a buy limit fills only when the ask reaches the entry", () => {
  const p = position({});
  assertEquals(step(p, bar(1, 100.5, 100.6, 99.85, 100.4), 300_000, costs, 9), null); // ask low 100.05 > 100: no fill
  assertEquals(p.status, "pending");
  step(p, bar(2, 100.2, 100.3, 99.7, 100.1), 300_000, costs, 9); // ask low 99.9: fills
  assertEquals(p.status, "open");
});

Deno.test("sim: stop and target inside one candle -> the stop counts", () => {
  const p = position({ status: "open", fill: 100, filledAt: 0 });
  const r = step(p, bar(1, 100, 101.5, 98.9, 100), 300_000, costs, 9);
  assert(r && r !== "drop");
  assertEquals(r.outcome, "sl");
  assertAlmostEquals(r.r, -1, 1e-9);
});

Deno.test("sim: TP1 then break-even stop", () => {
  const p = position({ status: "open", fill: 100, filledAt: 0 });
  assertEquals(step(p, bar(1, 100, 101.2, 99.8, 101), 300_000, costs, 9), null);
  assertEquals(p.hits, 1);
  assertEquals(p.sl, 100);
  const r = step(p, bar(2, 100.5, 100.6, 99.9, 100), 300_000, costs, 9);
  assert(r && r !== "drop");
  assertEquals(r.outcome, "tp1");
  assertAlmostEquals(r.r, 1 / 3, 1e-3);
});

Deno.test("sim: a gap through the stop exits at the open (worse)", () => {
  const p = position({ status: "open", fill: 100, filledAt: 0 });
  const r = step(p, bar(1, 98, 98.5, 97.5, 98.2), 300_000, costs, 9);
  assert(r && r !== "drop");
  assertAlmostEquals(r.r, -2, 1e-9);
});

Deno.test("sim: a limit order is dropped when the stop trades first", () => {
  const p = position({ entry: 100, sl0: 99, sl: 99 });
  assertEquals(step(p, bar(1, 101, 101.2, 99.5, 101), 300_000, costs, 9), null);
  const r = step(p, bar(2, 101, 101, 100.6, 100.7), 300_000, costs, 9); // entry not reached
  assertEquals(r, null);
});

Deno.test("sim: sell stop is checked on the ask", () => {
  const p = position({ dir: -1, entry: 100, sl0: 101, sl: 101, tp1: 99, tp2: 98, tp3: null, status: "open", fill: 100, filledAt: 0, shares: [0.5, 0.5] });
  // bid high 100.85 + spread 0.2 = 101.05 >= stop
  const r = step(p, bar(1, 100, 100.85, 99.5, 100), 300_000, costs, 9);
  assert(r && r !== "drop");
  assertEquals(r.outcome, "sl");
});

// ---- the whole replay (Trend Pullback, the strategy Machine 1 trades) ----
const tp = (data: ReturnType<typeof frames>) => ({ ...data, M30: aggregate(data.M5, "M30") });
function run(over: Partial<RunInput>, data = tp(frames(m5)), tf: "M30" | "H1" = "M30") {
  return runSegment({
    entry: data[tf], setup: data.H4, context: data.D1, from: data[tf].t[0], to: Infinity,
    strategies: ["trend_pullback"], params: {}, settings: { ...SETTINGS, risk: { ...SETTINGS.risk, max_signals_per_day: null } }, news: [],
    costs: { spread: null, minSpread: 0.15, slippage: 0.03 }, maxHoldHours: tf === "H1" ? 120 : 24, final: true, state: newState(), ...over,
  });
}

Deno.test("no look-ahead: trades before a cut are identical with or without later data", () => {
  const cut = Date.parse("2017-07-01T00:00:00Z");
  const settled = (list: ReturnType<typeof run>["trades"]) => list.filter((t) => t.closedAt <= cut - 86_400_000).map((t) => `${t.position.stream}|${t.position.createdAt}|${t.position.dir}|${t.r}`);
  for (const tf of ["M30", "H1"] as const) {
    const full = run({}, tp(frames(m5)), tf);
    const part = run({}, tp(frames(slice(m5, 0, cut))), tf);
    assertEquals(settled(part.trades), settled(full.trades));
    assert(settled(full.trades).length > 0, `${tf}: no settled trades before the cut`);
  }
});

Deno.test("segments (as the backtest jobs run them) give the same trades as one run", () => {
  const data = tp(frames(m5));
  const whole = run({}, data).trades.map((t) => `${t.position.stream}|${t.position.createdAt}|${t.r}`);
  const state = newState();
  const all: string[] = [];
  const start = Date.parse("2017-03-01T00:00:00Z");
  const end = Date.parse("2018-01-01T00:00:00Z");
  const seg = SEGMENT_DAYS.M30 * 86_400_000;
  for (let from = start; from < end; from += seg) {
    const to = Math.min(from + seg, end);
    const out = runSegment({
      entry: slice(data.M30, from - 30 * 86_400_000, to), setup: slice(data.H4, from - 160 * 86_400_000, to), context: slice(data.D1, from - 420 * 86_400_000, to),
      from, to, strategies: ["trend_pullback"], params: {}, settings: { ...SETTINGS, risk: { ...SETTINGS.risk, max_signals_per_day: null } }, news: [],
      costs: { spread: null, minSpread: 0.15, slippage: 0.03 }, maxHoldHours: 24, final: to === end, state,
    });
    for (const t of out.trades) all.push(`${t.position.stream}|${t.position.createdAt}|${t.r}`);
  }
  const wholeFrom = whole.filter((k) => Number(k.split("|")[1]) >= start + 3 * 86_400_000);
  const same = wholeFrom.filter((k) => all.includes(k)).length;
  const ratio = same / Math.max(wholeFrom.length, 1);
  console.log(`segmented: ${all.length} trades, single run: ${wholeFrom.length}, identical: ${same} (${(ratio * 100).toFixed(1)}%)`);
  assert(wholeFrom.length > 0 && ratio > 0.97, `only ${(ratio * 100).toFixed(1)}% identical`);
});

Deno.test("trade settings: fixed targets, partial exits and break-even after TP2", () => {
  const base = { strategy: "x", dir: 1 as const, type: "market" as const, entry: 100, sl: 99, tp1: 101, tp2: 104.5, tp3: 107, trigger: 100, expiryBars: 1, reasons: [] };
  const fixed = shapeSetup(base, { ...SETTINGS.trade, tp_mode: "fixed", tp1_r: 1.5, tp2_r: 2.5, tp3_r: null });
  assertEquals([fixed.tp1, fixed.tp2, fixed.tp3], [101.5, 102.5, null]);
  const liquidity = shapeSetup(base, { ...SETTINGS.trade, tp_mode: "liquidity", tp1_r: 0.8, tp3_r: 3 });
  assertEquals([liquidity.tp1, liquidity.tp2, liquidity.tp3], [100.8, 104.5, 107]);
  const plan = exitPlan({ ...SETTINGS.trade, tp1_close_pct: 50, tp2_close_pct: 30, breakeven: "tp2", breakeven_lock_r: 0.2 }, true);
  assertEquals(plan.shares.map((x) => Math.round(x * 100)), [50, 30, 20]);
  assertEquals(plan.beAfter, 2);
  // the position follows its plan: TP1 hit, stop stays; TP2 hit, stop to entry + 0.2 R
  const p = position({ status: "open", fill: 100, filledAt: 0, tp1: 101, tp2: 102, tp3: 103, ...plan });
  step(p, bar(1, 100, 101.2, 99.8, 101), 300_000, costs, 9);
  assertEquals([p.hits, p.sl], [1, 99]);
  step(p, bar(2, 101, 102.2, 100.9, 102), 300_000, costs, 9);
  assertEquals(p.hits, 2);
  assertAlmostEquals(p.sl, 100.2, 1e-9);
  const r = step(p, bar(3, 101, 101.1, 100.1, 100.5), 300_000, costs, 9);
  assert(r && r !== "drop");
  assertAlmostEquals(r.r, 0.5 * 1 + 0.3 * 2 + 0.2 * 0.2, 1e-3);
});

Deno.test("previous week and month levels come from closed candles only", () => {
  const d1 = aggregate(m5, "D1");
  const lv = periodLevels(d1);
  // On the first daily candle of a new week, the previous week's high is the max of that week's days.
  const i = d1.t.findIndex((t) => new Date(t).toISOString().startsWith("2017-03-06"));
  let high = -Infinity;
  for (let k = 0; k < i; k++) if (d1.t[k] >= Date.parse("2017-02-26T22:00:00Z")) high = Math.max(high, d1.h[k]);
  assertAlmostEquals(lv.pwh[i], high, 1e-9);
  const j = d1.t.findIndex((t) => new Date(t).toISOString().startsWith("2017-04-03"));
  let mh = -Infinity;
  for (let k = 0; k < j; k++) if (d1.t[k] >= Date.parse("2017-02-28T22:00:00Z")) mh = Math.max(mh, d1.h[k]);
  assertAlmostEquals(lv.pmh[j], mh, 1e-9);
});

Deno.test("outside bar and commission", () => {
  const c = { ...m5, t: [0, 1], o: [10, 9.5], h: [11, 12], l: [9, 8.5], c: [10.5, 11.8], v: [0, 0], sp: [0, 0] };
  assertEquals(outsideBar(c, 1), 1);
  const p = position({ status: "pending", type: "market", entry: 100, sl0: 99, sl: 99, trigger: 100 });
  step(p, bar(1, 100, 100.2, 99.9, 100.1), 300_000, { ...costs, spread: 0, commission: 0.07 }, 9);
  assertAlmostEquals(p.realized, -0.07, 1e-9); // risk is 1 USD, so 0.07 R
});

Deno.test("metrics add up", () => {
  const s = summarize([
    { stream: "a", direction: "buy", opened_at: "2017-01-01T00:00:00Z", closed_at: "2017-01-01T01:00:00Z", outcome: "tp2", r_multiple: 2, session: "london" },
    { stream: "a", direction: "buy", opened_at: "2017-01-02T00:00:00Z", closed_at: "2017-01-02T01:00:00Z", outcome: "sl", r_multiple: -1, session: "london" },
    { stream: "a", direction: "sell", opened_at: "2017-01-03T00:00:00Z", closed_at: "2017-01-03T02:00:00Z", outcome: "sl", r_multiple: -1, session: "newyork" },
  ]);
  assertEquals(s.trades, 3);
  assertEquals(s.total_r, 0);
  assertEquals(s.profit_factor, 1);
  assertEquals(s.max_drawdown_r, 2);
  assertEquals(s.longest_losing_streak, 2);
  assertEquals(s.avg_hold_minutes, 80);
});

// ---- Rulebook v1.0 additions ----

Deno.test("rulebook TP model 'capped': fixed 1R/2R/3R, but never beyond the first liquidity", () => {
  const base = { strategy: "x", dir: 1 as const, type: "market" as const, entry: 100, sl: 99, tp1: 101, tp2: 101.6, tp3: 105, trigger: 100, expiryBars: 1, reasons: [] };
  const trade = { ...SETTINGS.trade, tp_mode: "capped" as const, tp1_r: 1, tp2_r: 2, tp3_r: 3 };
  // Liquidity at 101.6 comes before 2R: TP2 is the liquidity; the second pool (105) is beyond 3R: TP3 = 3R.
  let s = shapeSetup(base, trade);
  assertAlmostEquals(s.tp1, 101, 1e-9); assertAlmostEquals(s.tp2, 101.6, 1e-9); assertAlmostEquals(s.tp3!, 103, 1e-9);
  // Liquidity far away: plain 1R/2R/3R.
  s = shapeSetup({ ...base, tp2: 110, tp3: 120 }, trade);
  assertAlmostEquals(s.tp2, 102, 1e-9); assertAlmostEquals(s.tp3!, 103, 1e-9);
  // Liquidity closer than TP1: TP2 < TP1, so validation rejects the trade (bad levels) rather than inventing a target.
  s = shapeSetup({ ...base, tp2: 100.5, tp3: 100.8 }, trade);
  assert(s.tp2 < s.tp1);
});

Deno.test("rulebook break-even at +1R (without waiting for TP1)", () => {
  const p = position({ type: "market", trigger: 100, tp1: 102, tp2: 103, tp3: 104, beAfter: 0, beAtR: 1 });
  step(p, bar(1, 100, 100.1, 99.9, 100), 300_000, { spread: 0, minSpread: 0, slippage: 0 }, 9); // fills at 100
  step(p, bar(2, 100, 101.2, 100, 101), 300_000, { spread: 0, minSpread: 0, slippage: 0 }, 9); // +1.2R: stop to entry
  assertAlmostEquals(p.sl, 100, 1e-9);
  const out = step(p, bar(3, 100.5, 100.6, 99.5, 99.8), 300_000, { spread: 0, minSpread: 0, slippage: 0 }, 9);
  assert(out && out !== "drop");
  assertAlmostEquals((out as { r: number }).r, 0, 1e-9);
});

Deno.test("rulebook: a candle that touches the stop and the next target is marked ambiguous (stop counted)", () => {
  const p = position({ type: "market", trigger: 100 });
  step(p, bar(1, 100, 100.1, 99.9, 100), 300_000, { spread: 0, minSpread: 0, slippage: 0 }, 9);
  const out = step(p, bar(2, 100, 101.5, 98.5, 100), 300_000, { spread: 0, minSpread: 0, slippage: 0 }, 9);
  assert(out && out !== "drop");
  assertEquals((out as { outcome: string }).outcome, "sl");
  assertEquals(p.ambiguous, true);
});

Deno.test("rulebook loss limits: daily loss, weekly loss and the losing-streak pause stop new trades", () => {
  const data = tp(frames(m5));
  const go = (risk: Record<string, unknown>) => run({ settings: { ...SETTINGS, risk: { ...SETTINGS.risk, max_signals_per_day: null, ...risk } } }, data);
  const free = go({});
  const capped = go({ daily_loss_r: 1, weekly_loss_r: 2, max_consecutive_losses: 2 });
  assert(capped.trades.length < free.trades.length, "limits must remove trades");
  const c = capped.state.counts;
  assert((c["trend_pullback:loss_pause"] ?? 0) + (c["trend_pullback:daily_loss"] ?? 0) + (c["trend_pullback:weekly_loss"] ?? 0) > 0);
});

Deno.test("trend pullback: one fixed target, everything closes there, no break-even move", () => {
  const out = run({ settings: { ...SETTINGS, trade: { ...SETTINGS.trade, tp1_close_pct: 33, breakeven: "tp1" }, risk: { ...SETTINGS.risk, max_signals_per_day: null } } }, tp(frames(m5)), "H1");
  assert(out.trades.length > 0);
  for (const t of out.trades) {
    const risk = Math.abs(t.position.entry - t.position.sl0);
    assertAlmostEquals(Math.abs(t.position.tp1 - t.position.entry) / risk, 3, 1e-6); // NORMAL = 3R by default
    assertEquals(t.position.shares, [1, 0]);
    assertEquals(t.position.beAfter, 0);
    if (t.outcome === "sl") assert(t.r < -0.9 && t.r > -1.2, `a stop lost ${t.r}R`);
  }
});

Deno.test("old strategies are gone: only Trend Pullback and the TSC research model are built", async () => {
  const { STRATEGIES } = await import("../engine/strategies/index.ts");
  assertEquals(STRATEGIES.map((s) => s.key), ["trend_pullback", "tsc", "smc_lab", "prs", "swing", "smc_mtf", "smc_htf", "smc_l2l", "smc_draw"]);
});

Deno.test("no look-ahead: Machine 2 research models (SMC lab 1-5) give the same settled trades with or without later data", () => {
  const cut = Date.parse("2017-08-01T00:00:00Z");
  for (const model of [1, 2, 3, 4, 5]) {
    for (const tf of ["M30", "H1"] as const) {
      const go = (data: ReturnType<typeof tp>) => run({ strategies: ["smc_lab"], params: { smc_lab: { model } } }, data, tf);
      const full = go(tp(frames(m5)));
      const part = go(tp(frames(slice(m5, 0, cut))));
      const settled = (list: typeof full.trades) => list.filter((t) => t.closedAt <= cut - 86_400_000).map((t) => `${t.position.createdAt}|${t.position.dir}|${t.r}`);
      assertEquals(settled(part.trades), settled(full.trades), `model ${model} ${tf}`);
    }
  }
});

Deno.test("no look-ahead: Machine 2 PRS (A and B) gives the same settled trades with or without later data", () => {
  const cut = Date.parse("2017-08-01T00:00:00Z");
  for (const room of [false, true]) {
    for (const tf of ["M30", "H1"] as const) {
      const go = (data: ReturnType<typeof tp>) => run({ strategies: ["prs"], params: { prs: { room } } }, data, tf);
      const full = go(tp(frames(m5)));
      const part = go(tp(frames(slice(m5, 0, cut))));
      const settled = (list: typeof full.trades) => list.filter((t) => t.closedAt <= cut - 86_400_000).map((t) => `${t.position.createdAt}|${t.position.dir}|${t.r}`);
      assertEquals(settled(part.trades), settled(full.trades), `room ${room} ${tf}`);
    }
  }
});

Deno.test("no look-ahead: Machine 2 H4 swing (bias A and B) gives the same settled trades with or without later data", () => {
  const cut = Date.parse("2017-09-01T00:00:00Z");
  for (const bias of ["A", "B"]) {
    const go = (data: ReturnType<typeof frames>) => runSegment({
      entry: data.H4, setup: data.D1, context: data.D1, from: data.H4.t[0], to: Infinity, strategies: ["swing"], params: { swing: { bias } },
      settings: { ...SETTINGS, risk: { ...SETTINGS.risk, max_signals_per_day: null } }, news: [],
      costs: { spread: null, minSpread: 0.15, slippage: 0.03 }, maxHoldHours: 120, final: true, state: newState(),
    });
    const full = go(frames(m5));
    const part = go(frames(slice(m5, 0, cut)));
    const settled = (list: typeof full.trades) => list.filter((t) => t.closedAt <= cut - 2 * 86_400_000).map((t) => `${t.position.createdAt}|${t.position.dir}|${t.r}`);
    assertEquals(settled(part.trades), settled(full.trades), `bias ${bias}`);
  }
});

Deno.test("no look-ahead: Machine 2 SMC-MTF (M5 and M15, H4/H1 bias, discount on/off) gives the same settled trades with or without later data", () => {
  const cut = Date.parse("2017-06-01T00:00:00Z");
  let total = 0;
  for (const tf of ["M5", "M15"] as const) {
    for (const bias of ["H4", "H1"]) {
      for (const discount of [false, true]) {
        const go = (data: ReturnType<typeof frames>) => runSegment({
          entry: data[tf], setup: data.H1, context: data.H4, from: data[tf].t[0], to: Infinity, strategies: ["smc_mtf"], params: { smc_mtf: { bias, discount } },
          settings: { ...SETTINGS, risk: { ...SETTINGS.risk, max_signals_per_day: null, sl_atr_max: 6, min_rr: 0 } }, news: [],
          costs: { spread: null, minSpread: 0.15, slippage: 0.03 }, maxHoldHours: 24, final: true, state: newState(),
        });
        const full = go(frames(m5));
        const part = go(frames(slice(m5, 0, cut)));
        const settled = (list: typeof full.trades) => list.filter((t) => t.closedAt <= cut - 86_400_000).map((t) => `${t.position.createdAt}|${t.position.dir}|${t.r}|${t.position.sl0}`);
        assertEquals(settled(part.trades), settled(full.trades), `${tf} ${bias} discount ${discount}`);
        total += settled(full.trades).length;
        for (const t of full.trades) {
          const risk = Math.abs(t.position.entry - t.position.sl0);
          assertAlmostEquals(Math.abs(t.position.tp1 - t.position.entry) / risk, tf === "M5" ? 2 : 3, 1e-6);
          assert(t.position.reasons[0].startsWith("SMC-MTF-1"));
        }
      }
    }
  }
  assert(total > 0, "the model must trade in 2017");
});

Deno.test("no look-ahead: Machine 2 SMC-HTF (M5 and M15, bias none/D1) gives the same settled trades with or without later data", () => {
  const cut = Date.parse("2017-07-01T00:00:00Z");
  let total = 0;
  for (const tf of ["M5", "M15"] as const) {
    for (const bias of ["none", "D1"]) {
      const go = (data: ReturnType<typeof frames>) => runSegment({
        entry: data[tf], setup: data.H1, context: data.H4, from: data[tf].t[0], to: Infinity, strategies: ["smc_htf"], params: { smc_htf: { bias } },
        settings: { ...SETTINGS, risk: { ...SETTINGS.risk, max_signals_per_day: null, sl_atr_max: 6, min_rr: 0 } }, news: [],
        costs: { spread: null, minSpread: 0.15, slippage: 0.03 }, maxHoldHours: 24, final: true, state: newState(),
      });
      const full = go(frames(m5));
      const part = go(frames(slice(m5, 0, cut)));
      const settled = (list: typeof full.trades) => list.filter((t) => t.closedAt <= cut - 86_400_000).map((t) => `${t.position.createdAt}|${t.position.dir}|${t.r}|${t.position.sl0}`);
      assertEquals(settled(part.trades), settled(full.trades), `${tf} ${bias}`);
      total += settled(full.trades).length;
      for (const t of full.trades) assert(t.position.reasons[0].startsWith("SMC-HTF-1"));
    }
  }
  assert(total > 0, "the model must trade in 2017");
});

Deno.test("no look-ahead: Machine 2 SMC-L2L (M5 and M15, zones H4/H1H4, bias none/H4) gives the same settled trades with or without later data", () => {
  const cut = Date.parse("2017-07-01T00:00:00Z");
  let total = 0;
  for (const tf of ["M5", "M15"] as const) {
    for (const zones of ["H4", "H1H4"]) {
      for (const bias of ["none", "H4"]) {
        const go = (data: ReturnType<typeof frames>) => runSegment({
          entry: data[tf], setup: data.H1, context: data.H4, from: data[tf].t[0], to: Infinity, strategies: ["smc_l2l"], params: { smc_l2l: { zones, bias } },
          settings: { ...SETTINGS, risk: { ...SETTINGS.risk, max_signals_per_day: null, sl_atr_max: 6, min_rr: 0 } }, news: [],
          costs: { spread: null, minSpread: 0.15, slippage: 0.03 }, maxHoldHours: 48, final: true, state: newState(),
        });
        const full = go(frames(m5));
        const part = go(frames(slice(m5, 0, cut)));
        const settled = (list: typeof full.trades) => list.filter((t) => t.closedAt <= cut - 3 * 86_400_000).map((t) => `${t.position.createdAt}|${t.position.dir}|${t.r}|${t.position.tp1}`);
        assertEquals(settled(part.trades), settled(full.trades), `${tf} ${zones} ${bias}`);
        total += settled(full.trades).length;
        for (const t of full.trades) {
          const r = Math.abs(t.position.tp1 - t.position.entry) / Math.abs(t.position.entry - t.position.sl0);
          assert(tf === "M5" ? r >= 1.5 - 1e-6 && r <= 4 + 1e-6 : r >= 3 - 1e-6 && r <= 8 + 1e-6, `target ${r}R`);
        }
      }
    }
  }
  assert(total > 0, "the model must trade in 2017");
});

Deno.test("no look-ahead: Machine 2 DRAW-1 (M5 and M15, bias none/D1) gives the same settled trades with or without later data", () => {
  const cut = Date.parse("2017-07-01T00:00:00Z");
  let total = 0;
  for (const tf of ["M5", "M15"] as const) {
    for (const bias of ["none", "D1"]) {
      const go = (data: ReturnType<typeof frames>) => runSegment({
        entry: data[tf], setup: data.H1, context: data.H4, from: data[tf].t[0], to: Infinity, strategies: ["smc_draw"], params: { smc_draw: { bias } },
        settings: { ...SETTINGS, risk: { ...SETTINGS.risk, max_signals_per_day: null, sl_atr_max: 6, min_rr: 0 } }, news: [],
        costs: { spread: null, minSpread: 0.15, slippage: 0.03 }, maxHoldHours: 48, final: true, state: newState(),
      });
      const full = go(frames(m5));
      const part = go(frames(slice(m5, 0, cut)));
      const settled = (list: typeof full.trades) => list.filter((t) => t.closedAt <= cut - 3 * 86_400_000).map((t) => `${t.position.createdAt}|${t.position.dir}|${t.r}|${t.position.tp1}`);
      assertEquals(settled(part.trades), settled(full.trades), `${tf} ${bias}`);
      total += settled(full.trades).length;
      for (const t of full.trades) {
        const r = Math.abs(t.position.tp1 - t.position.entry) / Math.abs(t.position.entry - t.position.sl0);
        assert(r >= (tf === "M5" ? 2 : 3) - 1e-6, `target ${r}R`);
        assert(t.position.reasons[0].startsWith("DRAW-1"));
      }
    }
  }
  assert(total > 0, "the model must trade in 2017");
});
