// Resumable 120-day Coinbase BTC-USD history import for private backtesting research only.
// This worker never creates customer signals, redistributes data, or executes trades.
import type { DB } from "./db.ts";
import { heartbeat, log, must } from "./db.ts";
import { aggregateH4, parseCoinbaseCandles } from "./coinbase.ts";
import { TF_MS, type TF } from "../engine/types.ts";

const BASE = "https://api.exchange.coinbase.com/products/BTC-USD/candles";
const FRAMES: TF[] = ["M5", "M15", "H1"];
const HISTORY_DAYS = 120;
const REQUESTS_PER_TICK = 4;
const LIMIT = 300;
const GRANULARITY: Record<string, number> = { M5: 300, M15: 900, H1: 3600 };

export function backfillWindow(nowMs: number, tf: TF, days = HISTORY_DAYS) {
  const duration = TF_MS[tf];
  const targetEnd = Math.floor(nowMs / duration) * duration;
  const start = Math.floor((targetEnd - days * 86_400_000) / duration) * duration;
  return { start, targetEnd };
}

type ProgressRow = { symbol: string; tf: TF; next_start_ms: number; target_end_ms: number; status: string; candles_stored: number };

async function ensureTasks(db: DB, nowMs: number) {
  for (const tf of FRAMES) {
    const window = backfillWindow(nowMs, tf);
    const { error } = await db.from("crypto_backfill_progress").upsert({ symbol: "BTCUSD", tf,
      start_ms: window.start, next_start_ms: window.start, target_end_ms: window.targetEnd,
      status: "pending", candles_stored: 0, last_error: null }, { onConflict: "symbol,tf", ignoreDuplicates: true });
    if (error) throw new Error("initialize BTCUSD backfill " + tf + ": " + error.message);
  }
}

async function fetchChunk(tf: TF, from: number, to: number, nowMs: number) {
  const duration = TF_MS[tf];
  const chunkEnd = Math.min(to, from + duration * LIMIT);
  const url = new URL(BASE);
  url.searchParams.set("granularity", String(GRANULARITY[tf]));
  url.searchParams.set("start", new Date(from).toISOString());
  url.searchParams.set("end", new Date(chunkEnd).toISOString());
  const response = await fetch(url, { headers: { accept: "application/json", "user-agent": "TarzanTown-Private-Research/1.0" }, signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error("Coinbase HTTP " + response.status);
  const rows = parseCoinbaseCandles(await response.json(), tf, nowMs, from, chunkEnd);
  return { rows, next: chunkEnd };
}

export async function runCryptoBackfill(db: DB, now: Date) {
  const nowMs = now.getTime();
  const { data: instrument, error: instrumentError } = await db.from("market_instruments").select("symbol")
    .eq("symbol", "BTCUSD").eq("asset_class", "crypto").eq("enabled", true).maybeSingle();
  if (instrumentError) throw new Error("load BTCUSD backfill instrument: " + instrumentError.message);
  if (!instrument) {
    await heartbeat(db, "crypto_historical_backfill", "off", { reason: "BTCUSD is disabled; other crypto symbols are intentionally excluded." });
    return { status: "off", requests: 0, completed: 0 };
  }
  const { data: locked } = await db.rpc("machine_lock", { p_name: "crypto_historical_backfill", p_seconds: 40 });
  if (locked !== true) return { status: "busy", requests: 0, completed: 0 };
  try {
    await ensureTasks(db, nowMs);
    const { data: pending, error } = await db.from("crypto_backfill_progress").select("*")
      .eq("symbol", "BTCUSD").in("tf", FRAMES).neq("status", "complete")
      .order("updated_at", { ascending: true }).limit(REQUESTS_PER_TICK);
    if (error) throw new Error("load BTCUSD backfill queue: " + error.message);
    let requests = 0, stored = 0;
    const failures: string[] = [];
    for (const row of (pending ?? []) as ProgressRow[]) {
      if (requests >= REQUESTS_PER_TICK) break;
      if (row.next_start_ms >= row.target_end_ms) {
        await db.from("crypto_backfill_progress").update({ status: "complete", last_error: null }).eq("symbol", row.symbol).eq("tf", row.tf);
        continue;
      }
      requests++;
      try {
        const { rows, next } = await fetchChunk(row.tf, row.next_start_ms, row.target_end_ms, nowMs);
        if (rows.length) await must(db.from("market_candles").upsert(rows, { onConflict: "symbol,tf,t", ignoreDuplicates: true }), "save Coinbase " + row.tf + " candles");
        if (row.tf === "H1" && rows.length) {
          const h4 = aggregateH4(rows);
          if (h4.length) await must(db.from("market_candles").upsert(h4, { onConflict: "symbol,tf,t", ignoreDuplicates: true }), "save derived BTCUSD H4 candles");
        }
        const finished = next >= row.target_end_ms;
        const { error: updateError } = await db.from("crypto_backfill_progress").update({
          next_start_ms: next, candles_stored: row.candles_stored + rows.length,
          status: finished ? "complete" : "pending", last_error: null, updated_at: now.toISOString(),
        }).eq("symbol", row.symbol).eq("tf", row.tf);
        if (updateError) throw new Error("update BTCUSD progress: " + updateError.message);
        stored += rows.length;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(row.tf + ": " + message);
        await db.from("crypto_backfill_progress").update({ status: "error", last_error: message.slice(0, 500), updated_at: now.toISOString() })
          .eq("symbol", row.symbol).eq("tf", row.tf);
      }
    }
    const { data: totals } = await db.from("crypto_backfill_progress").select("status,candles_stored")
      .eq("symbol", "BTCUSD").in("tf", FRAMES);
    const total = totals?.length ?? 0;
    const done = (totals ?? []).filter((row: { status: string }) => row.status === "complete").length;
    const count = (totals ?? []).reduce((sum: number, row: { candles_stored: number }) => sum + Number(row.candles_stored ?? 0), 0);
    const status = failures.length ? (stored ? "partial" : "error") : done === FRAMES.length ? "complete" : "running";
    const info = { provider: "Coinbase Exchange BTC-USD", scope: "private_research_only", history_days: HISTORY_DAYS,
      requests, stored_this_tick: stored, candles_stored_total: count, tasks_complete: done, tasks_total: FRAMES.length,
      percent: total ? Math.round(done / FRAMES.length * 100) : 0, failures: failures.slice(0, 10), at: now.toISOString(),
      other_crypto_symbols: "disabled" };
    await heartbeat(db, "crypto_historical_backfill", status, info);
    if (failures.length) await log(db, "crypto_historical_backfill", "warning", "BTCUSD historical backfill had request failures", { failures: failures.slice(0, 10) });
    return { status, requests, stored, completed: done, total: FRAMES.length, candles_stored: count, percent: info.percent, failures: failures.slice(0, 5) };
  } finally { await db.rpc("machine_unlock", { p_name: "crypto_historical_backfill" }); }
}
