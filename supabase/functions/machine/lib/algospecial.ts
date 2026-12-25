// AlgoSpecial free history API: UTC candles, bid prices, at most 2,000 rows and 31 days per request.
import type { TF } from "../engine/types.ts";
import type { DB } from "./db.ts";
import { must } from "./db.ts";

export const SOURCE = "algospecial";
export const BASE = () => Deno.env.get("ALGOSPECIAL_BASE") ?? "https://www.algospecial.com";
/** First day of the free history. */
export const DATA_START = Date.parse("2017-01-19T00:00:00Z");
/** Used only if the source cannot be asked where its history ends. */
export const FALLBACK_END = Date.parse("2026-10-31T00:00:00Z");

/** Where the archive of one timeframe ends today (the source updates it from time to time). */
export async function historyEnd(symbol: string, tf: TF): Promise<number> {
  try {
    const response = await fetch(`${BASE()}/api/data-quality.php?symbol=${encodeURIComponent(symbol)}&tf=${tf}`, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return FALLBACK_END;
    const body = await response.json() as { end?: string };
    const end = body.end ? Date.parse(`${body.end.slice(0, 10).replaceAll(".", "-")}T${body.end.slice(11, 19) || "00:00:00"}Z`) : NaN;
    return Number.isFinite(end) ? end + 60_000 : FALLBACK_END;
  } catch {
    return FALLBACK_END;
  }
}

/** Calendar days per request that stay under 2,000 rows (gold trades about 23 hours, 5 days a week). */
export const CHUNK_DAYS: Record<TF, number> = { M1: 1, M5: 7, M15: 28, M30: 31, H1: 31, H4: 31, D1: 31 };

const DAY = 86_400_000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface Chunk {
  tf: TF;
  from: string;
  to: string;
}

/** Chunks that cover [from, to) for one timeframe, aligned to fixed boundaries so they are shared between jobs. */
export function chunksFor(tf: TF, from: number, to: number, archiveEnd: number): Chunk[] {
  const size = CHUNK_DAYS[tf] * DAY;
  const start = Math.max(from, DATA_START);
  const end = Math.min(to, archiveEnd);
  const out: Chunk[] = [];
  for (let a = Math.floor(start / size) * size; a < end; a += size) out.push({ tf, from: day(a), to: day(a + size - DAY) });
  return out;
}

export async function missingChunks(db: DB, symbol: string, list: Chunk[]): Promise<Chunk[]> {
  const have = new Set<string>();
  for (const tf of [...new Set(list.map((c) => c.tf))]) {
    const mine = list.filter((c) => c.tf === tf);
    for (let k = 0; ; k += 1000) {
      const rows = await must(db.from("market_chunks").select("day_from").eq("symbol", symbol).eq("source", SOURCE).eq("tf", tf)
        .gte("day_from", mine[0].from).lte("day_from", mine[mine.length - 1].from).order("day_from").range(k, k + 999), "chunks") as { day_from: string }[];
      for (const row of rows) have.add(`${tf}|${row.day_from}`);
      if (rows.length < 1000) break;
    }
  }
  return list.filter((c) => !have.has(`${c.tf}|${c.from}`));
}

interface Row {
  Timestamp: string;
  Open: number;
  High: number;
  Low: number;
  Close: number;
  TickVolume: number;
  Spread: number;
}

/** Download one chunk and store it. Returns the number of candles, or throws (rate limit included). */
export async function fetchChunk(db: DB, symbol: string, chunk: Chunk): Promise<number> {
  const url = `${BASE()}/api/ohlc.php?symbol=${encodeURIComponent(symbol)}&tf=${chunk.tf}&from=${chunk.from}&to=${chunk.to}&format=json`;
  const response = await fetch(url, { headers: { "user-agent": "TarzanTown-XAUUSD-Machine/1 (backtesting)" }, signal: AbortSignal.timeout(20_000) });
  if (response.status === 429) throw new Error(`AlgoSpecial rate limit (retry after ${response.headers.get("retry-after") ?? "?"} s)`);
  if (!response.ok) throw new Error(`AlgoSpecial ${response.status} for ${chunk.tf} ${chunk.from}`);
  const body = await response.json() as { data?: Row[] };
  const rows = (body.data ?? []).map((r) => ({
    symbol, tf: chunk.tf, source: SOURCE,
    t: `${r.Timestamp.slice(0, 4)}-${r.Timestamp.slice(5, 7)}-${r.Timestamp.slice(8, 10)}T${r.Timestamp.slice(11, 19)}Z`,
    o: r.Open, h: r.High, l: r.Low, c: r.Close, v: r.TickVolume ?? 0,
    // Spread is in points of 0.001 for this 3-decimal symbol.
    sp: (r.Spread ?? 0) * 0.001,
  })).filter((r) => [r.o, r.h, r.l, r.c].every(Number.isFinite) && r.h >= r.l);
  for (let k = 0; k < rows.length; k += 1000) {
    await must(db.from("market_candles").upsert(rows.slice(k, k + 1000), { onConflict: "symbol,tf,t" }), "store candles");
  }
  await must(db.from("market_chunks").upsert({ symbol, tf: chunk.tf, source: SOURCE, day_from: chunk.from, day_to: chunk.to, rows: rows.length }), "store chunk");
  return rows.length;
}
