// Replay entry candles one by one. At each close the strategies see only closed candles of every timeframe;
// trades are filled and managed on later candles only. A run can be split into time segments: open trades and
// counters live in the state and continue in the next segment.
import { analyse, closedIndex, knownSwings } from "./analysis.ts";
import { agreement } from "./consensus.ts";
import { DayTracker, minutesToWeeklyClose, newsBlocked, nyTime, periodLevels, type Ctx } from "./context.ts";
import { closeNow, step, type Closed, type Costs, type Position } from "./sim.ts";
import { STRATEGIES } from "./strategies/index.ts";
import { tradingDay } from "./time.ts";
import type { Candles, EngineSettings, NewsEvent, Params } from "./types.ts";
import { exitPlan, shapeSetup } from "./trade.ts";
import { validate } from "./validate.ts";

/** Closed-trade results per stream, for the loss limits (rulebook Section 16). */
export interface StreamPnl {
  day: string;
  dayR: number;
  week: string;
  weekR: number;
  streak: number;
  pausedDay: string;
}

export interface RunState {
  open: Position[];
  daily: Record<string, { day: string; n: number }>;
  pnl?: Record<string, StreamPnl>;
  counts: Record<string, number>;
  lastT: number;
  seq: number;
}

export const newState = (): RunState => ({ open: [], daily: {}, pnl: {}, counts: {}, lastT: 0, seq: 0 });

/** Monday of the trading day's week (YYYY-MM-DD). */
function weekOf(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
}

export interface RunInput {
  entry: Candles;
  setup: Candles;
  context: Candles;
  /** Decide on entry candles that open in [from, to). Earlier candles only warm up the indicators. */
  from: number;
  to: number;
  strategies: string[];
  params: Record<string, Params>;
  settings: EngineSettings;
  news: NewsEvent[];
  costs: Costs;
  maxHoldHours: number;
  /** Close everything still open when the segment ends (last segment of a job). */
  final: boolean;
  state: RunState;
}

export function runSegment(input: RunInput): { trades: Closed[]; state: RunState } {
  const { entry, settings, state } = input;
  const E = analyse(entry, settings.risk.atr_period);
  const S = analyse(input.setup, settings.risk.atr_period);
  const C = analyse(input.context, settings.risk.atr_period);
  const mapS = closedIndex(entry, input.setup);
  const mapC = closedIndex(entry, input.context);
  const tracker = new DayTracker(settings);
  const periods = periodLevels(input.context);
  const selected = STRATEGIES.filter((s) => input.strategies.includes(s.key));
  const primaries = selected.filter((s) => s.primary && s.setup);
  const withConsensus = selected.filter((s) => s.key !== "news").length >= 2;
  const params: Record<string, Params> = {};
  for (const s of selected) params[s.key] = { ...s.defaults, ...(input.params[s.key] ?? {}) };
  const ctx: Ctx = {
    i: 0, now: 0, E, S, C, s: -1, cx: -1, sessions: [], nyMinute: 0, nyWeekday: 0, params, settings,
    day: tracker.state,
  };
  const trades: Closed[] = [];
  const ms = entry.ms;
  const maxHold = input.maxHoldHours * 3_600_000;
  const count = (key: string) => (state.counts[key] = (state.counts[key] ?? 0) + 1);
  const pnl = (state.pnl ??= {});
  const risk = settings.risk;
  /** Book a closed trade: counts, and the stream's day/week results and losing streak. */
  const closed = (result: Closed) => {
    trades.push(result);
    const stream = result.position.stream;
    if (result.position.ambiguous) count(`${stream}:ambiguous`);
    const day = tradingDay(result.closedAt);
    const week = weekOf(day);
    const st = (pnl[stream] ??= { day, dayR: 0, week, weekR: 0, streak: 0, pausedDay: "" });
    if (st.day !== day) { st.day = day; st.dayR = 0; }
    if (st.week !== week) { st.week = week; st.weekR = 0; }
    st.dayR += result.r;
    st.weekR += result.r;
    if (result.outcome === "sl" && result.r < 0) st.streak++;
    else if (result.r > 0) st.streak = 0;
    if (risk.max_consecutive_losses && st.streak >= risk.max_consecutive_losses) { st.pausedDay = day; st.streak = 0; }
  };
  /** Loss limits: no new trades for the rest of the day/week, or a pause after a losing streak. */
  const limit = (stream: string, day: string): "daily_loss" | "weekly_loss" | "loss_pause" | null => {
    const st = pnl[stream];
    if (!st) return null;
    if (st.pausedDay === day) return "loss_pause";
    if (risk.daily_loss_r && st.day === day && st.dayR <= -risk.daily_loss_r) return "daily_loss";
    if (risk.weekly_loss_r && st.week === weekOf(day) && st.weekR <= -risk.weekly_loss_r) return "weekly_loss";
    return null;
  };
  let lastBar = -1;

  for (let i = 0; i < entry.t.length; i++) {
    const t = entry.t[i];
    const sessions = tracker.update(i, t, entry.h[i], entry.l[i]);
    if (t < input.from || t <= state.lastT) continue;
    if (t >= input.to) break;
    lastBar = i;
    const bar = { t, o: entry.o[i], h: entry.h[i], l: entry.l[i], c: entry.c[i], sp: entry.sp[i] };
    const now = t + ms;
    const ny = nyTime(now);
    const toClose = minutesToWeeklyClose(settings, ny.weekday, ny.minute);

    // 1. Existing orders and trades move through this candle.
    const still: Position[] = [];
    for (const p of state.open) {
      if (p.lastT >= t) {
        still.push(p);
        continue;
      }
      const lateLimit = settings.risk.late_entry_atr * (Number.isFinite(E.atr[i]) ? E.atr[i] : Infinity);
      const result = step(p, bar, ms, input.costs, lateLimit);
      if (result === "drop") {
        count(`${p.stream}:not_filled`);
        continue;
      }
      if (result) {
        closed(result);
        continue;
      }
      if (p.status === "open" && (toClose <= 15 || (p.filledAt !== null && now - p.filledAt >= maxHold))) {
        closed(closeNow(p, bar, ms, input.costs, "time", toClose <= 15 ? "closed before the weekend" : "time limit"));
        continue;
      }
      // Trailing stop after TP1, from closed-candle information only; it only ever tightens.
      if (p.status === "open" && p.hits >= 1 && p.trail && p.trail !== "none" && Number.isFinite(E.atr[i])) {
        let level = NaN;
        if (p.trail === "atr") level = bar.c - p.dir * (p.trailAtr ?? 2) * E.atr[i];
        else {
          const sw = knownSwings(p.dir === 1 ? E.lows : E.highs, i, 1)[0];
          if (sw) level = sw.price - p.dir * 0.1 * E.atr[i];
        }
        if (Number.isFinite(level) && p.dir * (level - p.sl) > 0 && p.dir * (bar.c - level) > 0) p.sl = level;
      }
      if (p.status === "pending" && toClose <= 15) {
        count(`${p.stream}:not_filled`);
        continue;
      }
      still.push(p);
    }
    state.open = still;
    state.lastT = t;

    // 2. Decide at the close of this candle.
    ctx.i = i;
    ctx.now = now;
    ctx.s = mapS[i];
    ctx.cx = mapC[i];
    ctx.sessions = sessions;
    ctx.nyMinute = ny.minute;
    ctx.nyWeekday = ny.weekday;
    const k = ctx.cx;
    tracker.state.pwh = k >= 0 ? periods.pwh[k] : NaN;
    tracker.state.pwl = k >= 0 ? periods.pwl[k] : NaN;
    tracker.state.pmh = k >= 0 ? periods.pmh[k] : NaN;
    tracker.state.pml = k >= 0 ? periods.pml[k] : NaN;
    if (i < 60 || ctx.s < 20 || ctx.cx < 10) continue; // not enough history yet
    const blocked = newsBlocked(settings, input.news, now) !== null;
    const day = tradingDay(now);
    const daily = (stream: string) => (state.daily[stream]?.day === day ? state.daily[stream].n : 0);
    const busy = (stream: string) => state.open.some((p) => p.stream === stream);
    // One direction for all strategies: the first order or trade sets it until every position is closed or dropped.
    const rule = settings.risk.direction_rule ?? "off";
    const direction = (setup: { dir: number }): "direction_conflict" | "against_h4" | null => {
      if (rule === "off") return null;
      if (state.open.some((p) => p.dir !== setup.dir)) return "direction_conflict";
      if (rule === "with_h4" && (ctx.cx >= 0 ? ctx.C.st.trend[ctx.cx] : 0) !== setup.dir) return "against_h4";
      return null;
    };
    const open = (stream: string, setup: NonNullable<ReturnType<NonNullable<typeof primaries[number]["setup"]>>>, agree: string[]) => {
      state.seq++;
      const plan = exitPlan(settings.trade, setup.tp3 !== null, Boolean((setup as { fixedRR?: number }).fixedRR));
      state.open.push({
        ...plan,
        id: `${stream}-${state.seq}`, stream, strategies: agree, dir: setup.dir, type: setup.type, entry: setup.entry, sl0: setup.sl, sl: setup.sl,
        tp1: setup.tp1, tp2: setup.tp2, tp3: setup.tp3, trigger: setup.trigger, status: "pending", createdAt: now,
        expiresAt: setup.type === "market" ? now + ms : now + setup.expiryBars * ms,
        filledAt: null, fill: setup.entry, left: 1, hits: 0, realized: 0, lastT: t, session: sessions.join("+") || "off",
        reasons: setup.reasons, timeframe: entry.tf,
      });
      state.daily[stream] = { day, n: daily(stream) + 1 };
      count(`${stream}:signals`);
    };
    let consensusDone = false;
    for (const strategy of primaries) {
      const raw = strategy.setup!(ctx, params[strategy.key]);
      if (!raw) continue;
      const setup = shapeSetup(raw, settings.trade);
      count(`${strategy.key}:setups`);
      const solo = validate(setup, ctx, { news: blocked, dailyCount: daily(strategy.key), busy: busy(strategy.key) }) ?? limit(strategy.key, day) ?? direction(setup);
      if (solo) count(`${strategy.key}:${solo}`);
      else open(strategy.key, setup, [strategy.key]);
      if (withConsensus && !consensusDone) {
        const agree = agreement(setup, ctx, selected, params);
        if (!agree.ok) {
          count("consensus:no_agreement");
          continue;
        }
        const reason = validate(setup, ctx, { news: blocked, dailyCount: daily("consensus"), busy: busy("consensus") }) ?? limit("consensus", day) ?? direction(setup);
        if (reason) count(`consensus:${reason}`);
        else {
          open("consensus", { ...setup, reasons: [...setup.reasons, `agreed: ${agree.agree.join(", ")}`] }, agree.agree);
          consensusDone = true;
        }
      }
    }
  }

  if (input.final && lastBar >= 0) {
    const bar = { t: entry.t[lastBar], o: entry.o[lastBar], h: entry.h[lastBar], l: entry.l[lastBar], c: entry.c[lastBar], sp: entry.sp[lastBar] };
    for (const p of state.open) {
      if (p.status === "open") closed(closeNow(p, bar, ms, input.costs, "open", "still open when the test period ended"));
      else count(`${p.stream}:not_filled`);
    }
    state.open = [];
  }
  return { trades, state };
}
