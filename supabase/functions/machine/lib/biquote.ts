// biquote.io: free MetaTrader 5 prices (no key). Only rolling windows of recent candles, so the engine stores
// every closed candle it sees; over time this becomes the history after the AlgoSpecial archive ends.
import type { TF } from "../engine/types.ts";
import { must, type DB } from "./db.ts";

export const SOURCE = "biquote";
const BASE = () => Deno.env.get("BIQUOTE_BASE") ?? "https://biquote.io";
const INTERVAL: Record<TF, string> = { M1: "1m", M5: "5m", M15: "15m", M30: "30m", H1: "1h", H4: "4h", D1: "1d" };
// Maximum safe request windows based on the documented rolling candle counts (not an archive).
const RANGE_MS: Record<TF, number> = {
  M1: 4 * 60 * 60_000,       // 240 bars, provider retains about 300
  M5: 20 * 60 * 60_000,      // 240 bars, provider retains about 288
  M15: 36 * 60 * 60_000,     // 144 bars, provider retains about 192
  M30: 72 * 60 * 60_000,     // 144 bars, provider retains about 192
  H1: 6 * 86_400_000,        // 144 bars, provider retains about 168
  H4: 25 * 86_400_000,       // 150 bars, provider retains about 180
  D1: 400 * 86_400_000,      // 400 bars, provider retains about 500
};

export interface RangeChunk {
  tf: TF;
  from: string;
  to: string;
}

/** Start of the provider's retained rolling window for this timeframe. */
export function retentionStart(tf: TF, now = Date.now()): number { return now - RANGE_MS[tf]; }

/** Stable UTC-aligned date ranges for OHLC requests inside the provider's rolling window. */
export function rangeChunks(tf: TF, from: number, to: number): RangeChunk[] {
  const size = RANGE_MS[tf];
  const out: RangeChunk[] = [];
  for (let start = Math.floor(from / size) * size; start < to; start += size) {
    const end = Math.min(start + size, to);
    const rangeFrom = Math.max(start, from);
    if (end > rangeFrom) out.push({ tf, from: new Date(rangeFrom).toISOString(), to: new Date(end).toISOString() });
  }
  return out;
}


interface Bar {
  openTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  tickVolume?: number;
  isOpen?: boolean;
}

/** Download the window of one timeframe and keep the closed candles that are not stored yet. Returns how many came back. */
export async function storeWindow(db: DB, symbol: string, tf: TF): Promise<{ received: number; newest: string | null }> {
  const url = `${BASE()}/api/${encodeURIComponent(symbol)}/ohlc?interval=${INTERVAL[tf]}&limit=1000`;
  const response = await fetch(url, { headers: { "user-agent": "TarzanTown-XAUUSD-Machine/1" }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`biquote ${response.status} for ${tf}`);
  const body = await response.json() as { bars?: Bar[] };
  const rows = (body.bars ?? [])
    .filter((b) => !b.isOpen && [b.open, b.high, b.low, b.close].every(Number.isFinite) && b.high >= b.low && !Number.isNaN(Date.parse(b.openTime)))
    .map((b) => ({ symbol, tf, source: SOURCE, t: new Date(Date.parse(b.openTime)).toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.tickVolume ?? 0, sp: 0 }));
  // The archive (AlgoSpecial) stays the reference where both exist: existing candles are never overwritten.
  for (let k = 0; k < rows.length; k += 1000) {
    await must(db.from("market_candles").upsert(rows.slice(k, k + 1000), { onConflict: "symbol,tf,t", ignoreDuplicates: true }), "store live candles");
  }
  const newest = rows.reduce<string | null>((best, r) => (!best || r.t > best ? r.t : best), null);
  return { received: rows.length, newest };
}

/**
 * Query a bounded range within BiQuote's retained rolling OHLC window.
 * This endpoint is not a long-term archive; older gaps must be supplied by an archive provider.
 */
export async function storeRange(db: DB, symbol: string, chunk: RangeChunk): Promise<{ received: number; newest: string | null }> {
  const url = new URL(`${BASE()}/api/${encodeURIComponent(symbol)}/ohlc`);
  url.searchParams.set("interval", INTERVAL[chunk.tf]);
  url.searchParams.set("from", chunk.from);
  url.searchParams.set("to", chunk.to);
  url.searchParams.set("limit", "1000");
  const response = await fetch(url, { headers: { "user-agent": "TarzanTown-XAUUSD-Machine/1 (historical range)" }, signal: AbortSignal.timeout(20_000) });
  if (response.status === 429) throw new Error(`biquote rate limit for ${chunk.tf}; retry after ${response.headers.get("retry-after") ?? "60"} seconds`);
  if (!response.ok) throw new Error(`biquote ${response.status} for ${chunk.tf} range ${chunk.from} to ${chunk.to}`);
  const body = await response.json() as { bars?: Bar[] };
  if (!Array.isArray(body.bars)) throw new Error(`biquote returned an invalid ${chunk.tf} historical response`);
  const fromMs = Date.parse(chunk.from), toMs = Date.parse(chunk.to);
  const rows = body.bars
    .filter((b) => !b.isOpen && [b.open, b.high, b.low, b.close].every(Number.isFinite) && b.high >= b.low && Number.isFinite(Date.parse(b.openTime)))
    .map((b) => ({ symbol, tf: chunk.tf, source: SOURCE, t: new Date(Date.parse(b.openTime)).toISOString(), o: b.open, h: b.high, l: b.low, c: b.close, v: b.tickVolume ?? 0, sp: 0 }))
    .filter((r) => Date.parse(r.t) >= fromMs && Date.parse(r.t) < toMs);
  for (let k = 0; k < rows.length; k += 1000) {
    await must(db.from("market_candles").upsert(rows.slice(k, k + 1000), { onConflict: "symbol,tf,t", ignoreDuplicates: true }), "store historical biquote candles");
  }
  const dayFrom = chunk.from.slice(0, 10);
  const dayTo = new Date(Math.max(fromMs, toMs - 1)).toISOString().slice(0, 10);
  await must(db.from("market_chunks").upsert({ symbol, tf: chunk.tf, source: SOURCE, day_from: dayFrom, day_to: dayTo, rows: rows.length }, { onConflict: "symbol,tf,source,day_from" }), "store biquote range marker");
  const newest = rows.reduce<string | null>((best, r) => (!best || r.t > best ? r.t : best), null);
  return { received: rows.length, newest };
}


/** Which timeframes to refresh this minute: M1 every minute, M5–M30 every 5 minutes, H1–D1 every 15 minutes. */
export function dueTimeframes(now: Date): TF[] {
  const minute = now.getUTCMinutes();
  const out: TF[] = ["M1"];
  if (minute % 5 === 0) out.push("M5", "M15", "M30");
  if (minute % 15 === 0) out.push("H1", "H4", "D1");
  return out;
}
