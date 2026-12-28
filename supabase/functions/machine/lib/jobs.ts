// Backtest jobs, run a little at a time: each call downloads missing history or replays the next segment,
// keeps the state in backtest_jobs.state, and stops well inside the function's time limits.
import { newState, runSegment, type RunState } from "../engine/backtest.ts";
import { BTC_FRAMES, type SetupKind } from "./btc_engine.ts";
import { backtestBtc } from "./btc_backtest.ts";
import { report, type TradeLike } from "../engine/metrics.ts";
import { frameSet, SEGMENT_DAYS, warmupMs } from "../engine/plan.ts";
import { maxHoldHours } from "../engine/trade.ts";
import type { Closed } from "../engine/sim.ts";
import { BUILT, STRATEGIES } from "../engine/strategies/index.ts";
import { isTF, TF_MS, type EngineSettings, type NewsEvent, type Params, type TF } from "../engine/types.ts";
import { chunksFor, DATA_START, fetchChunk, historyEnd, missingChunks, SOURCE, type Chunk } from "./algospecial.ts";
import { rangeChunks, storeRange, type RangeChunk } from "./biquote.ts";
import { candles, log, markSource, must, type DB } from "./db.ts";

export const ENGINE_VERSION = "2.0.1";
const SYMBOL = "XAUUSD";
const DAY = 86_400_000;

interface JobRow {
  id: string;
  name: string;
  symbol: string;
  strategy_keys: string[];
  timeframes: string[];
  date_from: string;
  date_to: string;
  params: Record<string, unknown>;
  status: string;
  progress: number;
  state: JobState;
}

interface JobState {
  phase?: "data" | "run" | "report";
  tfs?: TF[];
  tfIndex?: number;
  cursor?: number;
  from?: number;
  to?: number;
  run?: RunState;
  chunksTotal?: number;
  chunksDone?: number;
  settings?: EngineSettings;
  params?: Record<string, Params>;
  costs?: { spread: number | null; minSpread: number; slippage: number; commission?: number };
  versions?: Record<string, number>;
  archiveEnd?: Record<string, number>;
  liveDone?: boolean;
  liveChunks?: RangeChunk[];
  liveChunkIndex?: number;
  notes?: string[];
  trades?: number;
  counts?: Record<string, number>;
}

const toTrade = (jobId: string, t: Closed, symbol: string) => {
  const digits = symbol === SYMBOL ? 3 : 8;
  const price = (value: number) => Math.round(value * 10 ** digits) / 10 ** digits;
  return ({
  job_id: jobId,
  strategy: t.position.stream,
  agree: t.position.strategies,
  timeframe: t.position.timeframe,
  direction: t.position.dir === 1 ? "buy" : "sell",
  opened_at: new Date(t.position.filledAt ?? t.position.createdAt).toISOString(),
  closed_at: new Date(t.closedAt).toISOString(),
  entry: price(t.position.fill),
  sl: price(t.position.sl0),
  tp1: price(t.position.tp1),
  tp2: price(t.position.tp2),
  tp3: t.position.tp3 === null ? null : price(t.position.tp3),
  outcome: t.outcome,
  r_multiple: t.r,
  session: t.position.session,
  explanation: [...t.position.reasons, t.note].join(" · ").slice(0, 2000),
  });
};

async function save(db: DB, job: JobRow, patch: Partial<JobRow> & { error?: string | null; finished_at?: string; started_at?: string }) {
  await must(db.from("backtest_jobs").update({ ...patch, heartbeat_at: new Date().toISOString() }).eq("id", job.id), "save job");
}

function start(job: JobRow, live: EngineSettings, params: Record<string, Params>): JobState {
  const tfs = job.timeframes.filter(isTF) as TF[];
  const notes: string[] = [];
  const skipped = job.strategy_keys.filter((key) => !BUILT.has(key));
  if (skipped.length) notes.push(`Not built yet, skipped: ${skipped.join(", ")}.`);
  const dropped = job.timeframes.filter((tf) => !isTF(tf));
  if (dropped.length) notes.push(`Timeframes not supported for entries: ${dropped.join(", ")}.`);
  const symbol = job.symbol || SYMBOL;
  const isCrypto = symbol !== SYMBOL;
  if (isCrypto && !isBtcJob(job)) notes.push('BTCUSD backtests use the BiQuote setups (btc_setup): M15 = Day Trade, M5 = Scalp.');
  const asked = Date.parse(`${job.date_from}T00:00:00Z`);
  const from = isCrypto ? asked : Math.max(asked, DATA_START + 60 * DAY);
  if (!isCrypto && from > asked) notes.push(`The test starts on ${new Date(from).toISOString().slice(0, 10)}: the free history starts on 2017-01-19 and the first 60 days warm up the indicators.`);
  const to = Math.min(Date.parse(`${job.date_to}T00:00:00Z`) + DAY, Date.now());
  // The job's own rules override Admin → Controls for this test only.
  const p = (job.params ?? {}) as Record<string, unknown>;
  const settings: EngineSettings = structuredClone(live);
  if (p.risk && typeof p.risk === "object") Object.assign(settings.risk, p.risk);
  if (p.trade && typeof p.trade === "object") Object.assign(settings.trade, p.trade);
  if (p.breakeven === false) settings.trade.breakeven = "never";
  if (isCrypto) {
    settings.market_hours.close_day = -1;
    settings.news.mode = 'adaptive';
    settings.trade.min_spread = 0;
    settings.trade.slippage = typeof p.slippage === 'number' ? p.slippage : 0;
    settings.trade.commission = typeof p.commission === 'number' ? p.commission : 0;
    notes.push('Crypto is 24/7. BiQuote BTCUSD indicative OHLC has no bid/ask spread; spread is zero and slippage/commission are excluded unless configured.');
  }
  if (p.risk || p.trade || p.breakeven === false) notes.push("This job used its own trade rules (see below), not the ones in Admin → Controls.");
  const jobStrategyParams = p.strategy_params && typeof p.strategy_params === "object" ? p.strategy_params as Record<string, Params> : {};
  const effectiveParams = { ...params };
  for (const key of job.strategy_keys) if (jobStrategyParams[key] && typeof jobStrategyParams[key] === "object") effectiveParams[key] = { ...(params[key] ?? {}), ...jobStrategyParams[key] };
  return {
    phase: "data", tfs, tfIndex: 0, from, to, cursor: from, run: newState(), chunksDone: 0, trades: 0,
    settings, params: effectiveParams,
    costs: {
      spread: isCrypto ? 0 : typeof p.spread === "number" ? p.spread : null,
      minSpread: settings.trade.min_spread,
      slippage: typeof p.slippage === "number" ? p.slippage : settings.trade.slippage,
      commission: settings.trade.commission ?? 0,
    },
    notes,
  };
}

/** Every timeframe the job reads, with the history each one needs before the start. */
function frames(state: JobState): { tf: TF; from: number }[] {
  const out = new Map<TF, number>();
  for (const tf of state.tfs ?? []) {
    const set = frameSet(tf);
    for (const [frame, role] of [[set.entry, "entry"], [set.setup, "setup"], [set.context, "context"]] as const) {
      const from = state.from! - warmupMs(frame, role);
      out.set(frame, Math.min(out.get(frame) ?? Infinity, from));
    }
  }
  return [...out].map(([tf, from]) => ({ tf, from }));
}

function neededChunks(state: JobState): Chunk[] {
  return frames(state).flatMap(({ tf, from }) => chunksFor(tf, from, state.to!, state.archiveEnd?.[tf] ?? 0));
}

/** Share of the expected candles that are stored for the entry timeframe in [from, to): gold trades about 23 h, 5 days a week. */
async function coverage(db: DB, symbol: string, tf: TF, from: number, to: number) {
  if (to <= from) return 1;
  const { count } = await db.from('market_candles').select('t', { count: 'exact', head: true }).eq('symbol', symbol).eq('tf', tf)
    .gte('t', new Date(from).toISOString()).lt('t', new Date(to).toISOString());
  const expected = symbol === SYMBOL ? Math.max(1, Math.floor((((to - from) / (7 * DAY)) * 5 * 23 * 3_600_000) / TF_MS[tf])) : Math.max(1, Math.floor((to - from) / TF_MS[tf]));
  return Math.min(1, (count ?? 0) / expected);
}

/** Work on one job until the budget is used. Returns true if the job still has work. */
/** RR to the strategy's final target (TP3, else TP2) for one stored trade. */
function targetR(row: { entry: number; sl: number; tp2: number | null; tp3: number | null }): number | undefined {
  const risk = Math.abs(Number(row.entry) - Number(row.sl));
  const target = row.tp3 ?? row.tp2;
  return risk > 0 && target !== null && target !== undefined ? Math.abs(Number(target) - Number(row.entry)) / risk : undefined;
}

export async function workOn(db: DB, job: JobRow, budget: { deadline: number; cpuMs: number }, live: { settings: EngineSettings; params: Record<string, Params>; versions: Record<string, number> }) {
  let state = job.state ?? {};
  if (!state.phase) {
    state = start(job, live.settings, live.params);
    state.versions = Object.fromEntries(job.strategy_keys.filter((key) => key in live.versions).map((key) => [key, live.versions[key]]));
    const symbol = job.symbol || SYMBOL;
    const validCryptoJob = symbol === SYMBOL || isBtcJob(job);
    if (!validCryptoJob) {
      await save(db, job, { status: "failed", error: "BTCUSD backtests use the BiQuote setups (btc_setup): M15 = Day Trade, M5 = Scalp. Other crypto instruments are off.", state });
      return false;
    }
    if (!state.tfs!.length || (symbol === SYMBOL && !job.strategy_keys.some((key) => BUILT.has(key)))) {
      await save(db, job, { status: "failed", error: "Choose at least one built strategy and one timeframe (M1 to D1).", state });
      return false;
    }
    await save(db, job, { status: "running", started_at: new Date().toISOString(), state, engine_version: ENGINE_VERSION } as Partial<JobRow>);
    await log(db, "backtester", "info", `Started "${job.name}"`, { job: job.id });
  } else if (job.status === "queued") {
    await save(db, job, { status: "running" }); // resumed after a pause
  }
  let cpu = 0;

  // 1. Crypto waits for its independently managed BiQuote BTCUSD backfill; XAUUSD retains its existing providers.
  if (state.phase === "data" && (job.symbol || SYMBOL) !== SYMBOL) {
    const symbol = job.symbol;
    const required = frames(state);
    const { data: progressRows, error: progressError } = await db.from("crypto_backfill_progress")
      .select("tf,status").eq("symbol", symbol).in("tf", required.map((item) => item.tf));
    if (progressError) throw new Error("load crypto backfill progress: " + progressError.message);
    const failedFrames = (progressRows ?? []).filter((row: { status: string }) => row.status === "error").map((row: { tf: string }) => row.tf);
    if (failedFrames.length) {
      const message = "Crypto backtest stopped: BiQuote does not currently provide verified long-range BTCUSD history for " + failedFrames.join(", ") + ". Use a licensed historical archive before testing this period.";
      await save(db, job, { status: "failed", error: message, state, progress: 20 });
      await log(db, "backtester", "warning", message, { job: job.id, symbol, failed_timeframes: failedFrames });
      return false;
    }
    const complete = new Set((progressRows ?? []).filter((row: { status: string }) => row.status === "complete").map((row: { tf: string }) => row.tf));
    state.chunksTotal = required.length;
    state.chunksDone = required.filter((item) => complete.has(item.tf)).length;
    if (state.chunksDone < state.chunksTotal) {
      await save(db, job, { state, progress: Math.min(19, Math.round((state.chunksDone / Math.max(state.chunksTotal, 1)) * 19)) });
      return true;
    }
    const lines: string[] = [];
    const gaps: string[] = [];
    for (const { tf, from } of required) {
      const share = await coverage(db, symbol, tf, from, state.to!);
      lines.push(tf + " " + Math.round(share * 100) + "%");
      if (share < 0.7) gaps.push(tf + " " + Math.round(share * 100) + "%");
    }
    state.notes!.push("BiQuote BTCUSD 24/7 historical coverage: " + lines.join(", ") + ".");
    if (gaps.length) {
      const message = "Crypto backtest stopped: candle coverage is too low (" + gaps.join(", ") + "; minimum 70%). Finish or extend historical backfill before testing this period.";
      await save(db, job, { status: "failed", error: message, state, progress: 20 });
      await log(db, "backtester", "warning", message, { job: job.id, symbol });
      return false;
    }
    state.phase = "run";
    await save(db, job, { state, progress: 20 });
  }

  if (state.phase === "data" && (job.symbol || SYMBOL) === SYMBOL) {
    if (!state.archiveEnd) {
      state.archiveEnd = {};
      for (const { tf } of frames(state)) state.archiveEnd[tf] = await historyEnd(SYMBOL, tf);
    }
    const all = neededChunks(state);
    state.chunksTotal = all.length;
    const missing = await missingChunks(db, SYMBOL, all);
    state.chunksDone = all.length - missing.length;
    for (const chunk of missing) {
      if (Date.now() > budget.deadline - 3000) break;
      await fetchChunk(db, SYMBOL, chunk);
      await markSource(db, "algospecial", null);
      state.chunksDone++;
      await new Promise((resolve) => setTimeout(resolve, 1100)); // stay under 60 requests a minute
    }
    if (state.chunksDone >= state.chunksTotal) {
      const archiveEnd = Math.min(...Object.values(state.archiveEnd));
      if (state.to! > archiveEnd) {
        // AlgoSpecial ends before the requested period. Backfill each timeframe in bounded
        // BiQuote ranges instead of asking its small rolling live window for the whole period.
        if (!state.liveChunks) {
          state.liveChunks = frames(state).flatMap(({ tf, from }) => {
            const tfArchiveEnd = state.archiveEnd?.[tf] ?? archiveEnd;
            return rangeChunks(tf, Math.max(from, tfArchiveEnd), state.to!);
          });
          state.liveChunkIndex = 0;
        }
        while ((state.liveChunkIndex ?? 0) < state.liveChunks.length && Date.now() < budget.deadline - 3000) {
          const chunk = state.liveChunks[state.liveChunkIndex ?? 0];
          const result = await storeRange(db, SYMBOL, chunk);
          await markSource(db, "biquote.io", null);
          if (result.received === 0) state.notes!.push(`BiQuote returned no ${chunk.tf} candles for ${chunk.from} to ${chunk.to}; this range will be included in the coverage check.`);
          state.liveChunkIndex = (state.liveChunkIndex ?? 0) + 1;
          const completed = state.chunksDone + state.liveChunkIndex;
          const total = state.chunksTotal + state.liveChunks.length;
          await save(db, job, { state, progress: Math.min(20, Math.round((completed / Math.max(total, 1)) * 20)) });
        }
        if ((state.liveChunkIndex ?? 0) < state.liveChunks.length) return true;

        const lines: string[] = [];
        const gaps: string[] = [];
        for (const { tf, from } of frames(state)) {
          const tfArchiveEnd = state.archiveEnd?.[tf] ?? archiveEnd;
          if (state.to! - tfArchiveEnd < DAY) {
            lines.push(tf + " archive boundary within 1 day of period end; partial-day coverage check skipped");
            continue;
          }
          const share = await coverage(db, SYMBOL, tf, Math.max(from, tfArchiveEnd), state.to!);
          lines.push(tf + " " + Math.round(share * 100) + "%");
          if (share < 0.7) gaps.push(tf + " " + Math.round(share * 100) + "%");
        }
        state.notes!.push(`After the AlgoSpecial archive, historical ranges were requested from biquote.io using its documented from/to OHLC endpoint. Coverage of expected candles: ${lines.join(", ")}.`);
        if (gaps.length) {
          const message = `Backtest stopped: historical candle coverage is too low for a reliable result (${gaps.join(", ")}; minimum 70%). The provider did not supply enough candles for one or more requested ranges.`;
          await save(db, job, { status: "failed", error: message, state, progress: 20 });
          await log(db, "backtester", "warning", message, { job: job.id });
          return false;
        }
      }
      state.phase = "run";
    }
    await save(db, job, { state, progress: Math.min(20, Math.round((state.chunksDone / Math.max(state.chunksTotal, 1)) * 20)) });
    if (state.phase === "data") return true;
  }

  // 2. Replay segment after segment.
  const newsRows = (job.symbol || SYMBOL) === SYMBOL
    ? await db.from("news_events").select("name, country, impact, scheduled_at, time_mode, source").gte("scheduled_at", new Date(state.from!).toISOString()).lte("scheduled_at", new Date(state.to!).toISOString())
    : { data: [] };
  const news: NewsEvent[] = (newsRows.data ?? []).map((n: { name: string; country: string; impact: "low" | "medium" | "high"; scheduled_at: string; time_mode?: string }) => ({ name: n.name, country: n.country, impact: n.impact, at: Date.parse(n.scheduled_at), timeMode: n.time_mode ?? "exact" }));
  const protectedNews = news.filter((event) => (!event.country || event.country === "USD") && state.settings!.news.impacts.includes(event.impact));
  const newsCoverage = {
    events_loaded: news.length,
    protected_events: protectedNews.length,
    exact_time_events: protectedNews.filter((event) => (event.timeMode ?? "exact") === "exact").length,
    date_only_events: protectedNews.filter((event) => (event.timeMode ?? "exact") !== "exact").length,
    first_event_at: news.length ? new Date(Math.min(...news.map((event) => event.at))).toISOString() : null,
    last_event_at: news.length ? new Date(Math.max(...news.map((event) => event.at))).toISOString() : null,
    sources: [...new Set((newsRows.data ?? []).map((row: { source?: string | null }) => row.source).filter((source): source is string => Boolean(source)))],
    mode: state.settings!.news.mode,
    before_minutes: state.settings!.news.before_minutes,
    after_minutes: state.settings!.news.after_minutes,
  };
  if (state.phase === "run" && isBtcJob(job)) {
    await runBtcJob(db, job, state);
    state.phase = "report";
    await save(db, job, { state, progress: 99 });
  }
  while (state.phase === "run" && Date.now() < budget.deadline - 5000 && cpu < budget.cpuMs) {
    const tf = state.tfs![state.tfIndex!];
    const set = frameSet(tf);
    const segFrom = state.cursor!;
    const segTo = Math.min(segFrom + SEGMENT_DAYS[tf] * DAY, state.to!);
    const [entry, setup, context] = await Promise.all([
      candles(db, job.symbol || SYMBOL, set.entry, segFrom - warmupMs(set.entry, "entry"), segTo),
      candles(db, job.symbol || SYMBOL, set.setup, segFrom - warmupMs(set.setup, "setup"), segTo),
      candles(db, job.symbol || SYMBOL, set.context, segFrom - warmupMs(set.context, "context"), segTo),
    ]);
    const final = segTo >= state.to!;
    const started = performance.now();
    const out = runSegment({
      entry, setup, context, from: segFrom, to: segTo, strategies: job.strategy_keys, params: state.params!, settings: state.settings!, news,
      costs: state.costs!, maxHoldHours: maxHoldHours(state.settings!.trade, tf), final, state: state.run!,
    });
    cpu += performance.now() - started;
    if (out.trades.length) {
      for (let k = 0; k < out.trades.length; k += 500) {
        await must(db.from("backtest_trades").insert(out.trades.slice(k, k + 500).map((t) => toTrade(job.id, t, job.symbol || SYMBOL))), "store trades");
      }
      state.trades = (state.trades ?? 0) + out.trades.length;
    }
    state.run = out.state;
    state.cursor = segTo;
    if (final) {
      state.tfIndex = state.tfIndex! + 1;
      if (state.tfIndex >= state.tfs!.length) state.phase = "report";
      else {
        state.cursor = state.from;
        state.counts = { ...(state.counts ?? {}), ...prefixed(tf, state.run!.counts) };
        state.run = newState();
      }
      if (state.phase === "report") state.counts = { ...(state.counts ?? {}), ...prefixed(tf, state.run!.counts) };
    }
    const span = state.to! - state.from!;
    const done = state.tfIndex! + (state.phase === "report" ? 0 : (state.cursor! - state.from!) / Math.max(span, 1));
    const progress = 20 + Math.min(79, Math.round((done / state.tfs!.length) * 79));
    // Re-read the status: the admin may have paused or cancelled meanwhile.
    const { data: now } = await db.from("backtest_jobs").select("status").eq("id", job.id).single();
    await save(db, job, { state, progress });
    if (now && now.status !== "running") return false;
  }

  // 3. Report.
  if (state.phase === "report") {
    const rows: TradeLike[] = [];
    for (let k = 0; ; k += 1000) {
      const page = await must(db.from("backtest_trades").select("strategy, timeframe, direction, opened_at, closed_at, outcome, r_multiple, session, entry, sl, tp2, tp3").eq("job_id", job.id).order("opened_at").range(k, k + 999), "load trades") as
        { strategy: string; timeframe: string; direction: "buy" | "sell"; opened_at: string; closed_at: string | null; outcome: string; r_multiple: number; session: string | null; entry: number; sl: number; tp2: number | null; tp3: number | null }[];
      for (const r of page) rows.push({ stream: label(r.strategy, r.timeframe, state.tfs!), direction: r.direction, opened_at: r.opened_at, closed_at: r.closed_at, outcome: r.outcome, r_multiple: Number(r.r_multiple), session: r.session, risk: (job.symbol || SYMBOL) === SYMBOL ? Math.abs(Number(r.entry) - Number(r.sl)) : undefined, target_r: targetR(r) });
      if (page.length < 1000) break;
    }
    const metrics = report(rows, {
      engine_version: ENGINE_VERSION,
      symbol: job.symbol || SYMBOL,
      market: (job.symbol || SYMBOL) === SYMBOL ? "XAUUSD" : "Crypto Spot 24/7",
      data_source: (job.symbol || SYMBOL) === SYMBOL ? "AlgoSpecial archive (XAUUSD, UTC, broker bid) + biquote.io (MetaTrader 5)" : "BiQuote BTCUSD indicative OHLC (UTC)",
      cost_model: (job.symbol || SYMBOL) === SYMBOL ? "broker spread/slippage/commission settings" : "BiQuote OHLC has no bid/ask spread; spread/slippage/commission excluded unless configured",
      period: { from: new Date(state.from!).toISOString().slice(0, 10), to: new Date(state.to! - DAY).toISOString().slice(0, 10) },
      timeframes: state.tfs,
      costs: state.costs,
      trade: state.settings!.trade,
      strategy_versions: state.versions ?? {},
      strategy_params: Object.fromEntries(Object.entries(state.params ?? {}).filter(([key]) => job.strategy_keys.includes(key))),
      consensus: state.settings!.consensus,
      risk: state.settings!.risk,
      news_coverage: newsCoverage,
      counts: state.counts ?? {},
      notes: [
        ...(state.notes ?? []),
        ...((job.symbol || SYMBOL) === SYMBOL ? ["Buys fill at the ask (bid + spread) and exit on the bid; sells the other way round."] : ["BiQuote BTCUSD indicative OHLC has no bid/ask spread. Spread is zero; slippage and commission are excluded unless configured on the job."]),
        "If the stop and a target are inside the same candle, the stop counts first. On the fill candle only the stop is checked.",
        "Strategies see closed candles only. Swing points count only after the candles that confirm them have closed.",
        news.length ? `${news.length} saved news events were used for the protection window.` : "No saved news events in this period: the news window could not be applied.",
        "Results are in R (multiples of each trade's risk). Past results never guarantee future results.",
      ],
    }, state.tfs!.flatMap((tf) => expectedStreams(job.strategy_keys).map((key) => label(key, tf, state.tfs!))));
    await must(db.from("backtest_results").upsert({ job_id: job.id, metrics, report: null }), "store result");
    await save(db, job, { status: "done", progress: 100, state: { ...state, run: undefined }, finished_at: new Date().toISOString() } as Partial<JobRow>);
    await log(db, "backtester", "info", `Finished "${job.name}": ${metrics.trades} trades, ${metrics.total_r} R (${metrics.headline})`, { job: job.id });
    return false;
  }
  return true;
}

/** With several entry timeframes each stream is reported per timeframe ("sr · M15"). */
const label = (stream: string, tf: string, tfs: string[]) => (tfs.length > 1 ? `${stream} · ${tf}` : stream);

/** One stream per strategy that can trade alone, plus "consensus" when two or more strategies vote. */
function expectedStreams(keys: string[]) {
  const built = STRATEGIES.filter((s) => keys.includes(s.key));
  const out = built.filter((s) => s.primary).map((s) => s.key);
  if (built.filter((s) => s.key !== "news").length >= 2) out.unshift("consensus");
  return out;
}

function prefixed(tf: string, counts: Record<string, number>) {
  return Object.fromEntries(Object.entries(counts).map(([k, v]) => [`${tf} ${k}`, v]));
}

/** Pick the running job first, then the oldest queued one. */
export async function nextJob(db: DB): Promise<JobRow | null> {
  const rows = await must(db.from("backtest_jobs").select("*").in("status", ["running", "queued"]).order("status", { ascending: false }).order("created_at").limit(1), "next job") as JobRow[];
  return rows[0] ?? null;
}

export async function failJob(db: DB, job: JobRow, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  // A rate limit is temporary: keep the job and try again next minute.
  if (/rate limit|biquote (?:429|5\d\d)|timed? ?out|fetch failed|connection reset/i.test(message)) {
    await log(db, "backtester", "warning", message, { job: job.id });
    return;
  }
  await save(db, job, { status: "failed", error: message.slice(0, 500) });
  await log(db, "backtester", "error", `"${job.name}" failed: ${message}`, { job: job.id });
}

export { SOURCE };


/** A BTCUSD job runs the BiQuote Day Trade (M15) and/or Scalp (M5) setup and nothing else. */
function isBtcJob(job: JobRow) {
  return job.symbol === "BTCUSD" && job.strategy_keys.length === 1 && job.strategy_keys[0] === "btc_setup"
    && job.timeframes.length > 0 && job.timeframes.every((tf) => tf === "M5" || tf === "M15");
}

/** Replay the live BTC scanner over the stored BiQuote candles (machine_candles returns BiQuote only for BTCUSD). */
async function runBtcJob(db: DB, job: JobRow, state: JobState) {
  const warm = 30 * DAY; // candles before the start only warm up the analysis
  const params = (state.params?.btc_setup ?? {}) as Record<string, unknown>;
  const costs = { spread: Number(state.costs?.spread ?? 0) || 0, slippage: Number(state.costs?.slippage ?? 0) || 0, feeRate: 0 };
  for (const tf of state.tfs!) {
    const kind: SetupKind = tf === "M15" ? "day_trade" : "scalp";
    const f = BTC_FRAMES[kind];
    const [entry, setup, context] = await Promise.all([
      candles(db, "BTCUSD", f.entry, state.from! - warm, state.to!),
      candles(db, "BTCUSD", f.setup, state.from! - warm, state.to!),
      candles(db, "BTCUSD", f.context, state.from! - warm, state.to!),
    ]);
    const out = backtestBtc(kind, { entry, setup, context }, params, state.settings!.risk.atr_period, costs, state.from!, state.to!);
    const rows = out.trades.map((t) => ({
      job_id: job.id, strategy: "btc_setup", agree: [kind], timeframe: tf, direction: t.direction,
      opened_at: t.opened_at, closed_at: t.closed_at, entry: t.entry, sl: t.sl, tp1: t.tp, tp2: null, tp3: null,
      outcome: t.outcome === "TP_HIT" ? "tp1" : t.outcome === "SL_HIT" ? "sl" : "open", r_multiple: Math.round(t.r_net * 1000) / 1000, session: null,
      explanation: `${kind === "day_trade" ? "Day Trade" : "Scalp"} 7/7 · ${t.checks.map((c) => c.label + ": " + c.detail).join(" · ")}`.slice(0, 2000),
    }));
    for (let k = 0; k < rows.length; k += 500) await must(db.from("backtest_trades").insert(rows.slice(k, k + 500)), "store BTC trades");
    state.trades = (state.trades ?? 0) + rows.length;
    state.counts = { ...(state.counts ?? {}), [`${tf}:btc_setup:judged`]: out.judged, [`${tf}:btc_setup:setups`]: out.complete, [`${tf}:btc_setup:too_short`]: out.tooShort };
  }
}
