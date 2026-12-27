// 24/7 crypto scanner. It writes research candidates only: never trading_signals and never Telegram.
import { newState, runSegment } from "../engine/backtest.ts";
import { strategyParams, candles as loadCandles, heartbeat, log, type DB } from "./db.ts";
import type { EngineSettings, TF } from "../engine/types.ts";
import { TF_MS } from "../engine/types.ts";

const ENTRY_FRAMES: TF[] = ["M5", "M15"];
const DAY = 86_400_000;

async function scanCryptoResearchUnlocked(db: DB, now: number, engine: EngineSettings) {
  const { data: instruments, error } = await db.from("market_instruments")
    .select("symbol").eq("asset_class", "crypto").eq("enabled", true).order("priority").limit(30);
  if (error) throw new Error("load crypto scanner universe: " + error.message);
  const symbols = (instruments ?? []).map((row: {symbol:string}) => row.symbol);
  if (!symbols.length) {
    await heartbeat(db, "crypto_signal_scanner", "off", { reason: "No enabled crypto instruments." });
    return { status: "no_instruments", scanned: 0, candidates: 0 };
  }

  const { data: marketBeat } = await db.from("worker_heartbeats").select("info").eq("worker", "crypto_market_data").maybeSingle();
  const ingestionBatch = Array.isArray((marketBeat?.info as Record<string, unknown> | null)?.batch)
    ? ((marketBeat!.info as Record<string, unknown>).batch as unknown[]).filter((value): value is string => typeof value === "string" && symbols.includes(value))
    : [];
  const batch = ingestionBatch.length ? ingestionBatch : symbols.slice(0, 4);
  const strategyState = await strategyParams(db);
  const settings = structuredClone(engine);
  settings.news.mode = "adaptive"; // Crypto research does not depend on the USD Forex Factory calendar.
  settings.market_hours.close_day = -1; // Crypto trades continuously; disable the simulator weekly-close guard.
  settings.risk.max_spread_points = null;

  let scanned = 0;
  let candidates = 0;
  let skipped = 0;
  const errors: string[] = [];
  // Scan the same small instrument batch whose candles were just refreshed by the ingestion worker.

  for (const symbol of batch) {
    for (const tf of ENTRY_FRAMES) {
      scanned++;
      try {
        const { data: latest, error: latestError } = await db.from("market_candles").select("t")
          .eq("symbol", symbol).eq("tf", tf).order("t", { ascending: false }).limit(1).maybeSingle();
        if (latestError) throw new Error("latest candle: " + latestError.message);
        if (!latest?.t) { skipped++; continue; }
        const lastOpen = Date.parse(latest.t);
        const closeAt = lastOpen + TF_MS[tf];
        const staleLimit = Math.max(engine.risk.stale_data_seconds * 1000, TF_MS[tf] * 2);
        if (!Number.isFinite(lastOpen) || closeAt > now || now - closeAt > staleLimit) { skipped++; continue; }

        const setupTf: TF = "H1";
        const contextTf: TF = "H4";
        const from = now - 30 * DAY;
        const [entry, setup, context] = await Promise.all([
          loadCandles(db, symbol, tf, from, now + 1),
          loadCandles(db, symbol, setupTf, from, now + 1),
          loadCandles(db, symbol, contextTf, from, now + 1),
        ]);
        if (entry.t.length < 80 || setup.t.length < 55 || context.t.length < 25) { skipped++; continue; }
        const lastIndex = entry.t.length - 1;
        if (new Date(entry.t[lastIndex]).toISOString() !== new Date(lastOpen).toISOString()) { skipped++; continue; }

        const run = runSegment({
          entry, setup, context, from: lastOpen, to: lastOpen + 1,
          strategies: ["crypto_trend"], params: strategyState.params, settings, news: [],
          // Provider candles contain no bid/ask spread. Costs are intentionally excluded and disclosed.
          costs: { spread: null, minSpread: 0, slippage: 0, commission: 0 },
          maxHoldHours: settings.trade.max_hold_intraday_hours, final: false, state: newState(),
        });
        const candidate = run.state.open.find((position) => position.stream === "crypto_trend" && position.createdAt === closeAt);
        if (!candidate) continue;

        const dedupeKey = `${symbol}:crypto_trend:${tf}:${latest.t}`;
        const saved = await db.from("crypto_signal_candidates").upsert({
          symbol, timeframe: tf, strategy: "crypto_trend",
          direction: candidate.dir === 1 ? "buy" : "sell",
          entry: candidate.entry, sl: candidate.sl, tp1: candidate.tp1, tp2: candidate.tp2,
          candle_open: latest.t, created_at: new Date(closeAt).toISOString(),
          dedupe_key: dedupeKey, source: "binance_public", cost_model: "not_included",
          status: "research_only",
          details: {
            reference_price_type: "signal_candle_close_not_executable_fill",
            reasons: candidate.reasons, session: "24/7",
            higher_timeframes: ["H1", "H4"],
            source_license_scope: "private_non_commercial_research_only",
            spread_slippage_commission: "not_included",
            candle_close_at: new Date(closeAt).toISOString(),
          },
        }, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
        if (saved.error) throw new Error("save research candidate: " + saved.error.message);
        if (saved.data?.length) candidates++;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(`${symbol} ${tf}: ${message}`);
      }
    }
  }

  const status = errors.length ? (scanned > errors.length ? "partial" : "error") : "ok";
  await heartbeat(db, "crypto_signal_scanner", status, {
    provider: "Binance Public Spot API", mode: "research_only",
    symbols: batch, scanned, candidates, skipped, errors: errors.slice(0, 20),
    at: new Date(now).toISOString(),
    customer_delivery: false, telegram_delivery: false, execution: false,
  });
  if (errors.length) await log(db, "crypto_signal_scanner", "warning", "Crypto research scanner completed with errors", { errors: errors.slice(0, 20) });
  return { status, mode: "research_only", symbols: batch, scanned, candidates, skipped, errors: errors.slice(0, 10) };
}

/** Prevent overlapping cron ticks from scanning and writing the same instruments concurrently. */
export async function scanCryptoResearch(db: DB, now: number, engine: EngineSettings) {
  const { data: locked } = await db.rpc("machine_lock", { p_name: "crypto_signal_scanner", p_seconds: 45 });
  if (locked !== true) return { status: "busy", mode: "research_only", scanned: 0, candidates: 0 };
  try {
    return await scanCryptoResearchUnlocked(db, now, engine);
  } finally {
    await db.rpc("machine_unlock", { p_name: "crypto_signal_scanner" });
  }
}
