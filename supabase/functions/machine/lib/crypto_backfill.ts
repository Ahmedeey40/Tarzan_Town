// Resumable BiQuote BTCUSD historical import. Only closed candles are stored.
import type { DB } from "./db.ts";
import { heartbeat, log } from "./db.ts";
import { rangeChunks, storeRange } from "./biquote.ts";
import { TF_MS, type TF } from "../engine/types.ts";

const FRAMES: TF[] = ["M5", "M15", "H1", "H4"];
const HISTORY_DAYS = 120;
const REQUESTS_PER_TICK = 4;

export function backfillWindow(nowMs: number, tf: TF, days = HISTORY_DAYS) {
  const duration = TF_MS[tf];
  const targetEnd = Math.floor(nowMs / duration) * duration;
  const start = Math.floor((targetEnd - days * 86_400_000) / duration) * duration;
  return { start, targetEnd };
}

type ProgressRow = {
  symbol: string; tf: TF; next_start_ms: number; target_end_ms: number;
  status: string; candles_stored: number;
};

async function ensureTasks(db: DB, nowMs: number) {
  for (const tf of FRAMES) {
    const window = backfillWindow(nowMs, tf);
    const { error } = await db.from("crypto_backfill_progress").upsert({
      symbol: "BTCUSD", tf, start_ms: window.start, next_start_ms: window.start,
      target_end_ms: window.targetEnd, status: "pending", candles_stored: 0, last_error: null,
    }, { onConflict: "symbol,tf", ignoreDuplicates: true });
    if (error) throw new Error("initialize BiQuote BTCUSD backfill " + tf + ": " + error.message);
  }
}

export async function runCryptoBackfill(db: DB, now: Date) {
  const nowMs = now.getTime();
  const { data: instrument, error: instrumentError } = await db.from("market_instruments")
    .select("symbol,venue,enabled").eq("symbol", "BTCUSD").eq("asset_class", "crypto").maybeSingle();
  if (instrumentError) throw new Error("load BTCUSD backfill instrument: " + instrumentError.message);
  if (!instrument?.enabled || instrument.venue !== "biquote") {
    await heartbeat(db, "crypto_historical_backfill", "off", {
      reason: "BTCUSD BiQuote instrument is disabled or missing; other crypto symbols remain disabled.",
    });
    return { status: "off", requests: 0, completed: 0 };
  }

  const { data: locked } = await db.rpc("machine_lock", { p_name: "crypto_historical_backfill", p_seconds: 45 });
  if (locked !== true) return { status: "busy", requests: 0, completed: 0 };
  try {
    await ensureTasks(db, nowMs);
    const { data: pending, error } = await db.from("crypto_backfill_progress").select("*")
      .eq("symbol", "BTCUSD").in("tf", FRAMES).neq("status", "complete")
      .order("updated_at", { ascending: true }).limit(REQUESTS_PER_TICK);
    if (error) throw new Error("load BiQuote BTCUSD backfill queue: " + error.message);

    let requests = 0, stored = 0;
    const failures: string[] = [];
    for (const row of (pending ?? []) as ProgressRow[]) {
      if (requests >= REQUESTS_PER_TICK) break;
      if (row.next_start_ms >= row.target_end_ms) {
        await db.from("crypto_backfill_progress").update({ status: "complete", last_error: null })
          .eq("symbol", row.symbol).eq("tf", row.tf);
        continue;
      }
      const chunk = rangeChunks(row.tf, row.next_start_ms, row.target_end_ms)[0];
      if (!chunk) {
        failures.push(row.tf + ": no valid BiQuote range chunk");
        continue;
      }
      requests++;
      try {
        const result = await storeRange(db, "BTCUSD", chunk);
        const next = Date.parse(chunk.to);
        const finished = next >= row.target_end_ms;
        const { error: updateError } = await db.from("crypto_backfill_progress").update({
          next_start_ms: next, candles_stored: row.candles_stored + result.received,
          status: finished ? "complete" : "pending", last_error: null, updated_at: now.toISOString(),
        }).eq("symbol", row.symbol).eq("tf", row.tf);
        if (updateError) throw new Error("update BiQuote backfill progress: " + updateError.message);
        stored += result.received;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(row.tf + ": " + message);
        await db.from("crypto_backfill_progress").update({
          status: "error", last_error: message.slice(0, 500), updated_at: now.toISOString(),
        }).eq("symbol", row.symbol).eq("tf", row.tf);
      }
    }

    const { data: totals, error: totalsError } = await db.from("crypto_backfill_progress")
      .select("status,candles_stored").eq("symbol", "BTCUSD").in("tf", FRAMES);
    if (totalsError) throw new Error("read BiQuote backfill totals: " + totalsError.message);
    const total = totals?.length ?? 0;
    const done = (totals ?? []).filter((row: { status: string }) => row.status === "complete").length;
    const count = (totals ?? []).reduce((sum: number, row: { candles_stored: number }) => sum + Number(row.candles_stored ?? 0), 0);
    const status = failures.length ? (stored ? "partial" : "error") : done === FRAMES.length ? "complete" : "running";
    const info = {
      provider: "BiQuote BTCUSD", source: "biquote", history_days: HISTORY_DAYS,
      requests, stored_this_tick: stored, candles_stored_total: count,
      tasks_complete: done, tasks_total: FRAMES.length,
      percent: total ? Math.round(done / FRAMES.length * 100) : 0,
      failures: failures.slice(0, 10), at: now.toISOString(), other_crypto_symbols: "disabled",
    };
    await heartbeat(db, "crypto_historical_backfill", status, info);
    if (failures.length) await log(db, "crypto_historical_backfill", "warning",
      "BiQuote BTCUSD historical backfill had request failures", { failures: failures.slice(0, 10) });
    return { status, requests, stored, completed: done, total: FRAMES.length, candles_stored: count, percent: info.percent, failures: failures.slice(0, 5) };
  } finally {
    await db.rpc("machine_unlock", { p_name: "crypto_historical_backfill" });
  }
}
