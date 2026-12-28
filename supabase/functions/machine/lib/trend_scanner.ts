// Machine 1 live scanner: the Trend Pullback strategy (engine/strategies/trend_pullback.ts) on its three streams.
// Every stream runs the same shared engine as the backtests on closed candles only. A setup is a market order: the signal
// is created as soon as the setup candle has closed (entry = that close, which the next candle opens at), so members do not
// get it one candle late. The trade is then followed to its single target, stop or time limit by public.track_xau_signals().
// The strategy's settings are engineering constants here (not Admin parameters), identical to the validated backtests.
import { aggregate } from "../engine/aggregate.ts";
import { newState, runSegment } from "../engine/backtest.ts";
import { classification, TREND_PULLBACK_VERSION } from "../engine/strategies/trend_pullback.ts";
import { SMC_HTF_VERSION } from "../engine/strategies/smc_htf.ts";
import { maxHoldHours } from "../engine/trade.ts";
import { htfProgress, setupMarks, trendProgress, type ChartMarks, type Progress } from "../engine/progress.ts";
import { TF_MS, type Candles, type EngineSettings, type NewsEvent, type Params, type TF } from "../engine/types.ts";
import { candles as loadCandles, heartbeat, type DB } from "./db.ts";
import { reviewMinutes, reviewNeeded } from "./review.ts";

export const MACHINE_KEY = "trend";
const DAY = 86_400_000;

export interface Stream {
  key: string;
  symbol: "XAUUSD" | "BTCUSD";
  tf: Extract<TF, "M5" | "M30" | "H1">;
  rr: number;
  /** Machine 2+ streams: their own machine, strategy, parameters and stop limit (Machine 1 when absent). */
  machine?: string;
  strategy?: string;
  params?: Record<string, Params>;
  slAtrMax?: number;
  kind?: "SCALP" | "NORMAL";
  version?: string;
}

/** Validated configurations (docs/machine/strategy-trend-pullback.md). BTCUSD SCALP had no edge and is not offered. */
export const STREAMS: Stream[] = [
  { key: "XAUUSD:SCALP", symbol: "XAUUSD", tf: "M30", rr: 2 },
  { key: "XAUUSD:NORMAL", symbol: "XAUUSD", tf: "H1", rr: 3 },
  { key: "BTCUSD:NORMAL", symbol: "BTCUSD", tf: "H1", rr: 4 },
];

/** Machine 2 (admin forward test from 2026-12-28): SMC-HTF-1 SCALP on XAUUSD M5, exactly as researched
 *  (docs/machine/strategy-smc-htf.md, bias none, stop 0.5-6 ATR, entry cost <= 5% of the risk, 2R). */
export const MACHINE2_STREAMS: Stream[] = [
  { key: "XAUUSD:SCALP", symbol: "XAUUSD", tf: "M5", rr: 2, machine: "structure", strategy: "smc_htf", params: { smc_htf: { bias: "none" } }, slAtrMax: 6, kind: "SCALP", version: SMC_HTF_VERSION },
];

export function streamFor(symbol: string, tf: string): Stream | null {
  return STREAMS.find((s) => s.symbol === symbol && s.tf === tf) ?? null;
}

/** BTCUSD costs used in the validation: spread 0.04% of price, $5 slippage. */
export const BTC_SPREAD_SHARE = 0.0004;

/** The stream's engine settings: Admin market hours / news / review choices, the strategy's own risk and trade rules. */
export function streamSettings(admin: EngineSettings, stream: Stream): EngineSettings {
  const btc = stream.symbol === "BTCUSD";
  return {
    ...admin,
    risk: {
      ...admin.risk,
      min_rr: stream.rr, max_signals_per_day: null, atr_period: 14, sl_atr_min: 0.5, sl_atr_max: stream.slAtrMax ?? 3, max_spread_points: null,
      late_entry_atr: 0.5, direction_rule: "off", max_cost_r: 0.05, daily_loss_r: null, weekly_loss_r: null, max_consecutive_losses: null,
    },
    trade: {
      ...admin.trade, tp_mode: "fixed", tp1_r: stream.rr, tp2_r: stream.rr + 0.01, tp3_r: 0, tp1_close_pct: 100, tp2_close_pct: 0,
      breakeven: "never", trail: "none", commission: 0, max_hold_intraday_hours: 24, max_hold_swing_hours: 120,
      min_spread: btc ? 0 : 0.15, slippage: btc ? 5 : 0.03,
    },
    // BTCUSD trades 24/7: no weekly close.
    market_hours: btc ? { ...admin.market_hours, close_day: -1 } : admin.market_hours,
  };
}

/** History the indicators need before a decision (days): entry, H4 setup, and H1 for the D1 context. */
export const WARM_DAYS = { M5: 12, M30: 30, H1: 60, setup: 160, context: 420 };

/** D1 context from H1 in UTC days, as in the validation backtests. Candles whose day has not ended before `until` are dropped. */
export function dailyFromHourly(hourly: Candles, until: number): Candles {
  const days = aggregate(hourly, "D1");
  const keep = days.t.findIndex((t) => t + DAY > until);
  if (keep < 0) return days;
  return { ...days, t: days.t.slice(0, keep), o: days.o.slice(0, keep), h: days.h.slice(0, keep), l: days.l.slice(0, keep), c: days.c.slice(0, keep), v: days.v.slice(0, keep), sp: days.sp.slice(0, keep) };
}

/** BTCUSD candles carry no spread: use 0.04% of each candle's close, as in the validation. */
export function withBtcSpread(c: Candles): Candles {
  return { ...c, sp: c.c.map((close) => BTC_SPREAD_SHARE * close) };
}

async function loadFrames(db: DB, stream: Stream, now: number) {
  if (stream.tf === "M5") {
    // M5 entries use H1 swings and H4 zones (engine LADDER M5 -> H1 / H4), as in the research runs.
    const [entry, setup, context] = await Promise.all([
      loadCandles(db, stream.symbol, "M5", now - WARM_DAYS.M5 * DAY, now + 1),
      loadCandles(db, stream.symbol, "H1", now - WARM_DAYS.H1 * DAY, now + 1),
      loadCandles(db, stream.symbol, "H4", now - WARM_DAYS.setup * DAY, now + 1),
    ]);
    return { entry, setup, context };
  }
  const [entry, setup, hourly] = await Promise.all([
    loadCandles(db, stream.symbol, stream.tf, now - WARM_DAYS[stream.tf] * DAY, now + 1),
    loadCandles(db, stream.symbol, "H4", now - WARM_DAYS.setup * DAY, now + 1),
    loadCandles(db, stream.symbol, "H1", now - WARM_DAYS.context * DAY, now + 1),
  ]);
  const btc = stream.symbol === "BTCUSD";
  return { entry: btc ? withBtcSpread(entry) : entry, setup, context: dailyFromHourly(hourly, now) };
}

/** Largest move from the entry (share of the risk, either way) at which a signal is still sent. */
export const MAX_MOVE_R = 0.3;

/** Close of the newest closed M1 candle (else M5) if it is at most 3 minutes old. */
async function livePrice(db: DB, symbol: string, now: number): Promise<number | null> {
  for (const tf of ["M1", "M5"] as const) {
    const { data } = await db.from("market_candles").select("t,c").eq("symbol", symbol).eq("tf", tf).order("t", { ascending: false }).limit(1).maybeSingle();
    if (!data?.t) continue;
    const closeAt = Date.parse(data.t) + TF_MS[tf];
    if (closeAt <= now && now - closeAt <= 3 * 60_000) return Number(data.c);
  }
  return null;
}

export interface ScanContext {
  admin: EngineSettings;
  /** XAUUSD only: high-impact USD news inside the protection window blocks new setups. */
  news: NewsEvent[];
  /** Telegram delivery for this stream (Admin switches, BTCUSD subscription delivery rules). */
  telegram: boolean;
  secret: string;
  /** Per-stream state from the previous tick (last scanned candle). */
  previous: Record<string, unknown>;
}

export async function scanStream(db: DB, now: number, stream: Stream, scan: ScanContext) {
  const ms = TF_MS[stream.tf];
  const { data: latest, error } = await db.from("market_candles").select("t").eq("symbol", stream.symbol).eq("tf", stream.tf)
    .order("t", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`latest ${stream.symbol} ${stream.tf}: ${error.message}`);
  if (!latest?.t) return { status: "no_data" };
  const lastOpen = Date.parse(latest.t);
  const closeAt = lastOpen + ms;
  // A setup is only sent while its candle is fresh: a delayed candle (data gap) never produces a late entry.
  if (closeAt > now || now - closeAt > 10 * 60_000) return { status: "waiting_candle", last_bar: latest.t };
  if (scan.previous.last_bar === latest.t) return { status: "idle", last_bar: latest.t };

  const settings = streamSettings(scan.admin, stream);
  const strategy = stream.strategy ?? "trend_pullback";
  const machine = stream.machine ?? MACHINE_KEY;
  const { entry, setup, context } = await loadFrames(db, stream, now);
  if (entry.t.length < 200 || setup.t.length < 60 || context.t.length < 60) {
    return { status: "insufficient_history", last_bar: latest.t, bars: { entry: entry.t.length, setup: setup.t.length, context: context.t.length } };
  }
  if (entry.t[entry.t.length - 1] !== lastOpen) return { status: "data_mismatch", last_bar: latest.t };
  const run = runSegment({
    entry, setup, context, from: entry.t[0], to: lastOpen + 1,
    strategies: [strategy], params: stream.params ?? { trend_pullback: { rr_scalp: stream.rr, rr_normal: stream.rr } },
    settings, news: stream.symbol === "XAUUSD" ? scan.news : [],
    costs: { spread: null, minSpread: settings.trade.min_spread, slippage: settings.trade.slippage, commission: 0 },
    maxHoldHours: maxHoldHours(settings.trade, stream.tf), final: false, state: newState(),
  });
  // Setup progress for the admin's /mashin1 and /mashin2 Telegram check (reporting only; never blocks the scan).
  let progress: Progress | null = null;
  try {
    progress = strategy === "smc_htf" ? htfProgress(entry, setup, context, settings, stream.rr)
      : strategy === "trend_pullback" ? trendProgress(entry, setup, context, settings, stream.rr) : null;
  } catch (err) {
    console.error("setup progress", stream.key, err instanceof Error ? err.message : String(err));
  }
  const rejected = Object.fromEntries(Object.entries(run.state.counts).filter(([k]) => k.startsWith(strategy + ":")).map(([k, v]) => [k.slice(strategy.length + 1), v]));
  const fresh = run.state.open.filter((p) => p.createdAt === closeAt);
  // No chasing: the signal goes out only while price is still near the entry (within MAX_MOVE_R of the risk). The
  // newest closed M1 (else M5) candle is the live price; without a fresh price nothing is sent.
  const live = fresh.length ? await livePrice(db, stream.symbol, now) : null;
  const kind = stream.kind ?? classification(stream.tf)!;
  // Where the setup was found (zone, liquidity, structure break, pullback, entry): drawn on the signal's Telegram chart.
  let marks: ChartMarks | null = null;
  if (fresh.length) {
    try {
      marks = setupMarks(strategy, entry, setup, context, settings, stream.rr);
    } catch (err) {
      console.error("setup marks", stream.key, err instanceof Error ? err.message : String(err));
    }
  }
  const created: string[] = [];
  const telegram: unknown[] = [];
  const moved: unknown[] = [];
  for (const p of fresh) {
    const move = live === null ? null : p.dir * (live - p.entry) / Math.abs(p.entry - p.sl0);
    if (move === null || Math.abs(move) > MAX_MOVE_R) {
      moved.push({ created_at: new Date(p.createdAt).toISOString(), dir: p.dir, entry: p.entry, price: live, move_r: move === null ? null : Math.round(move * 100) / 100 });
      continue;
    }
    const dedupeKey = `${stream.symbol}:${strategy}:${stream.tf}:entry:${new Date(p.createdAt).toISOString()}`;
    const risk = Math.abs(p.entry - p.sl0);
    const cost = Math.max(entry.sp[entry.sp.length - 1] || 0, settings.trade.min_spread) + settings.trade.slippage;
    // The fixed target is the strategy's own (never "close to the minimum"): only cost and listed-strategy checks apply.
    // Machine 2 forward test: no admin review step (it is admin-only already).
    const review = machine === MACHINE_KEY
      ? reviewNeeded({ ...scan.admin.risk, min_rr: 0 }, { stream: strategy, strategies: [strategy], risk, tp2Distance: Math.abs(p.tp1 - p.entry), entryCost: cost })
      : { needed: false, reasons: [] as string[] };
    const inserted = await db.from("trading_signals").insert({
      symbol: stream.symbol, direction: p.dir === 1 ? "buy" : "sell", entry: p.entry, sl: p.sl0, tp1: p.tp1, tp2: null, tp3: null,
      status: "active", created_at: new Date(closeAt).toISOString(), dedupe_key: dedupeKey, machine_key: machine,
      ...(review.needed ? {
        review: "pending", review_reason: review.reasons.join(" ").slice(0, 500),
        review_expires_at: new Date(Date.now() + reviewMinutes(scan.admin.risk) * 60_000).toISOString(),
      } : {}),
    }).select("id").single();
    if (inserted.error) {
      if (inserted.error.code === "23505") continue; // already created by an earlier tick
      throw new Error(`save ${strategy} signal: ` + inserted.error.message);
    }
    const id = inserted.data.id as string;
    const analysis = await db.from("signal_analysis").upsert({
      signal_id: id,
      details: {
        machine, strategy, strategies: [strategy], strategy_version: stream.version ?? TREND_PULLBACK_VERSION,
        classification: kind, timeframe: stream.tf, setup_timeframe: setup.tf, context_timeframe: stream.tf === "M5" ? "H4" : "D1",
        order_type: "market", direction: p.dir === 1 ? "buy" : "sell", risk_distance: risk, rr: stream.rr, rr_tp1: stream.rr,
        reasons: p.reasons, invalidation: p.reasons.find((r) => r.startsWith("invalid")) ?? null,
        max_hold_hours: maxHoldHours(settings.trade, stream.tf), session: p.session,
        setup_created_at: new Date(p.createdAt).toISOString(), entry_confirmed: true,
        ...(marks && marks.side === (p.dir === 1 ? "BUY" : "SELL") ? { marks } : {}),
      },
    }, { onConflict: "signal_id" });
    if (analysis.error) throw new Error(`save ${strategy} analysis: ` + analysis.error.message);
    created.push(id);
    if (scan.telegram) {
      try {
        const response = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/telegram-bot`, {
          method: "POST", headers: { "content-type": "application/json", "x-machine-secret": scan.secret },
          body: JSON.stringify({ action: review.needed ? "review" : "signal", signal_id: id }), signal: AbortSignal.timeout(20_000),
        });
        telegram.push({ signal_id: id, ...(await response.json().catch(() => ({ ok: false, status: response.status }))) });
      } catch (err) {
        telegram.push({ signal_id: id, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
  return {
    status: created.length ? "signal" : moved.length ? "moved" : "no_setup", last_bar: latest.t, signal_ids: created, telegram,
    open_positions: run.state.open.length, checks: rejected, ...(moved.length ? { not_sent_price_moved: moved } : {}),
    ...(progress ? { progress } : {}),
  };
}
