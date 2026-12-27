// Bounded, resumable historical Crypto OHLCV backfill from Binance public Spot klines.
// Research/testing only. This worker never creates customer signals or executes trades.
import type { DB } from "./db.ts";
import { heartbeat, log, must } from "./db.ts";
import { parseKlineRows } from "./binance.ts";
import { TF_MS, type TF } from "../engine/types.ts";

const BASE = "https://data-api.binance.vision/api/v3/klines";
const SOURCE = "binance_public";
const FRAMES: TF[] = ["M5", "M15", "H1", "H4"];
const HISTORY_DAYS = 120;
const REQUESTS_PER_TICK = 4;
const LIMIT = 1000;
const INTERVAL: Record<TF, string> = { M1:"1m", M5:"5m", M15:"15m", M30:"30m", H1:"1h", H4:"4h", D1:"1d" };

export function backfillWindow(nowMs: number, tf: TF, days = HISTORY_DAYS) {
  const duration = TF_MS[tf];
  const targetEnd = Math.floor(nowMs / duration) * duration;
  const start = Math.floor((targetEnd - days * 86_400_000) / duration) * duration;
  return { start, targetEnd };
}

export function nextBackfillCursor(lastOpenMs: number, tf: TF) {
  return lastOpenMs + TF_MS[tf];
}

type ProgressRow = {
  symbol: string; tf: TF; next_start_ms: number; target_end_ms: number;
  status: string; candles_stored: number;
};

async function ensureTasks(db: DB, nowMs: number, symbols: string[]) {
  for (const symbol of symbols) {
    for (const tf of FRAMES) {
      const window = backfillWindow(nowMs, tf);
      const { error } = await db.from("crypto_backfill_progress").upsert({
        symbol, tf, start_ms: window.start, next_start_ms: window.start,
        target_end_ms: window.targetEnd, status: "pending", candles_stored: 0,
        last_error: null,
      }, { onConflict: "symbol,tf", ignoreDuplicates: true });
      if (error) throw new Error("initialize crypto backfill " + symbol + " " + tf + ": " + error.message);
    }
  }
}

async function fetchChunk(symbol: string, tf: TF, from: number, to: number, nowMs: number) {
  const url = new URL(BASE);
  url.searchParams.set("symbol", symbol);
  url.searchParams.set("interval", INTERVAL[tf]);
  url.searchParams.set("startTime", String(from));
  url.searchParams.set("endTime", String(to - 1));
  url.searchParams.set("limit", String(LIMIT));
  const response = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error("Binance HTTP " + response.status);
  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) throw new Error("Invalid Binance historical klines response");
  const rows = parseKlineRows(payload, symbol, tf, nowMs);
  return rows;
}

export async function runCryptoBackfill(db: DB, now: Date) {
  const nowMs = now.getTime();
  const { data: instruments, error: instrumentError } = await db.from("market_instruments")
    .select("symbol").eq("asset_class", "crypto").eq("enabled", true).order("priority").limit(30);
  if (instrumentError) throw new Error("load crypto backfill instruments: " + instrumentError.message);
  const symbols = (instruments ?? []).map((row: { symbol: string }) => row.symbol)
    .filter((symbol: string) => /^[A-Z0-9]{5,24}$/.test(symbol));
  if (!symbols.length) {
    await heartbeat(db, "crypto_historical_backfill", "off", { reason: "No enabled crypto instruments." });
    return { status: "no_instruments", requests: 0, completed: 0 };
  }

  const { data: locked } = await db.rpc("machine_lock", { p_name: "crypto_historical_backfill", p_seconds: 40 });
  if (locked !== true) return { status: "busy", requests: 0, completed: 0 };

  try {
    await ensureTasks(db, nowMs, symbols);
    const { data: pending, error } = await db.from("crypto_backfill_progress").select("*")
      .in("symbol", symbols).in("tf", FRAMES).neq("status", "complete")
      .order("updated_at", { ascending: true }).limit(REQUESTS_PER_TICK);
    if (error) throw new Error("load crypto backfill queue: " + error.message);

    let requests = 0;
    let stored = 0;
    let completed = 0;
    const failures: string[] = [];
    for (const row of (pending ?? []) as ProgressRow[]) {
      if (requests >= REQUESTS_PER_TICK) break;
      if (row.next_start_ms >= row.target_end_ms) {
        await db.from("crypto_backfill_progress").update({ status: "complete", last_error: null }).eq("symbol", row.symbol).eq("tf", row.tf);
        completed++;
        continue;
      }
      requests++;
      try {
        const candles = await fetchChunk(row.symbol, row.tf, row.next_start_ms, row.target_end_ms, nowMs);
        if (candles.length) {
          const { error: saveError } = await db.from("market_candles").upsert(candles, {
            onConflict: "symbol,tf,t", ignoreDuplicates: true,
          });
          if (saveError) throw new Error("save candles: " + saveError.message);
        }
        const next = candles.length ? nextBackfillCursor(Date.parse(candles[candles.length - 1].t), row.tf) : row.target_end_ms;
        const finished = next >= row.target_end_ms || candles.length < LIMIT;
        const { error: updateError } = await db.from("crypto_backfill_progress").update({
          next_start_ms: Math.min(next, row.target_end_ms),
          candles_stored: row.candles_stored + candles.length,
          status: finished ? "complete" : "pending",
          last_error: null,
          updated_at: now.toISOString(),
        }).eq("symbol", row.symbol).eq("tf", row.tf);
        if (updateError) throw new Error("update progress: " + updateError.message);
        stored += candles.length;
        if (finished) completed++;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(row.symbol + " " + row.tf + ": " + message);
        await db.from("crypto_backfill_progress").update({ status: "error", last_error: message.slice(0, 500), updated_at: now.toISOString() })
          .eq("symbol", row.symbol).eq("tf", row.tf);
      }
    }

    const { data: totals } = await db.from("crypto_backfill_progress").select("status,candles_stored").in("symbol", symbols).in("tf", FRAMES);
    const total = totals?.length ?? 0;
    const done = (totals ?? []).filter((row: { status: string }) => row.status === "complete").length;
    const count = (totals ?? []).reduce((sum: number, row: { candles_stored: number }) => sum + Number(row.candles_stored ?? 0), 0);
    const status = failures.length ? (stored ? "partial" : "error") : done === total ? "complete" : "running";
    const info = { provider: "Binance Public Spot API", scope: "private_non_commercial_research_only", history_days: HISTORY_DAYS,
      requests, stored_this_tick: stored, candles_stored_total: count, tasks_complete: done, tasks_total: total,
      percent: total ? Math.round(done / total * 100) : 0, failures: failures.slice(0, 10), at: now.toISOString() };
    await heartbeat(db, "crypto_historical_backfill", status, info);
    if (failures.length) await log(db, "crypto_historical_backfill", "warning", "Historical backfill had request failures", { failures: failures.slice(0, 10) });
    return { status, requests, stored, completed: done, total, candles_stored: count, percent: info.percent, failures: failures.slice(0, 5) };
  } finally {
    await db.rpc("machine_unlock", { p_name: "crypto_historical_backfill" });
  }
}
