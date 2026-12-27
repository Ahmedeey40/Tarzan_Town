// Coinbase Exchange BTC-USD market data adapter for private research/backtesting only.
// Coinbase Market Data Terms prohibit using this feed in end-user applications or redistributing it.
import type { DB } from "./db.ts";
import { must } from "./db.ts";
import type { TF } from "../engine/types.ts";

const BASE = "https://api.exchange.coinbase.com/products/BTC-USD/candles";
const SOURCE = "coinbase_exchange";
const GRANULARITY: Partial<Record<TF, number>> = { M5: 300, M15: 900, H1: 3600 };
const DURATION: Partial<Record<TF, number>> = { M5: 300_000, M15: 900_000, H1: 3_600_000 };
const H4_MS = 14_400_000;

type CoinbaseCandle = [number, number | string, number | string, number | string, number | string, number | string];

export function parseCoinbaseCandles(payload: unknown, tf: TF, nowMs: number, fromMs = 0, toMs = nowMs) {
  const duration = DURATION[tf];
  if (!duration || !Array.isArray(payload)) throw new Error("Invalid Coinbase candle payload/timeframe");
  const rows = (payload as CoinbaseCandle[]).filter((c) => Array.isArray(c) && c.length >= 6)
    .map((c) => ({
      time: Number(c[0]), low: Number(c[1]), high: Number(c[2]),
      open: Number(c[3]), close: Number(c[4]), volume: Number(c[5]),
    }))
    .filter((c) => Number.isFinite(c.time) && c.time * 1000 >= fromMs && c.time * 1000 < toMs &&
      (c.time + duration / 1000) * 1000 <= nowMs &&
      [c.low, c.high, c.open, c.close, c.volume].every(Number.isFinite) && c.low > 0 && c.volume >= 0 &&
      c.high >= Math.max(c.open, c.close, c.low) && c.low <= Math.min(c.open, c.close));
  rows.sort((a, b) => a.time - b.time);
  return rows.map((c) => ({
    symbol: "BTCUSD", tf, t: new Date(c.time * 1000).toISOString(),
    o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume, sp: 0, source: SOURCE,
  }));
}

export function aggregateH4(hourly: Array<{ t: string; o: number; h: number; l: number; c: number; v: number }>) {
  const groups = new Map<number, typeof hourly>();
  for (const row of hourly) {
    const ms = Date.parse(row.t);
    if (!Number.isFinite(ms)) continue;
    const start = Math.floor(ms / H4_MS) * H4_MS;
    const group = groups.get(start) ?? [];
    group.push(row);
    groups.set(start, group);
  }
  const out = [];
  for (const [start, group] of groups) {
    group.sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
    if (group.length !== 4 || group.some((row, i) => Date.parse(row.t) !== start + i * 3_600_000)) continue;
    out.push({ symbol: "BTCUSD", tf: "H4", t: new Date(start).toISOString(), o: group[0].o,
      h: Math.max(...group.map((row) => row.h)), l: Math.min(...group.map((row) => row.l)),
      c: group[3].c, v: group.reduce((sum, row) => sum + row.v, 0), sp: 0, source: SOURCE });
  }
  return out;
}

async function fetchCandles(tf: TF, fromMs: number, toMs: number, nowMs: number) {
  const granularity = GRANULARITY[tf];
  if (!granularity) throw new Error("Unsupported Coinbase timeframe: " + tf);
  const url = new URL(BASE);
  url.searchParams.set("granularity", String(granularity));
  url.searchParams.set("start", new Date(fromMs).toISOString());
  url.searchParams.set("end", new Date(toMs).toISOString());
  const response = await fetch(url, { headers: { accept: "application/json", "user-agent": "TarzanTown-Private-Research/1.0" }, signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error("Coinbase HTTP " + response.status);
  return parseCoinbaseCandles(await response.json(), tf, nowMs, fromMs, toMs);
}

export async function storeCryptoWindows(db: DB, now: Date): Promise<Record<string, unknown>> {
  const { data: instruments, error } = await db.from("market_instruments").select("symbol")
    .eq("asset_class", "crypto").eq("enabled", true).eq("symbol", "BTCUSD");
  if (error) throw new Error("load Coinbase BTCUSD instrument: " + error.message);
  if (!instruments?.length) return { status: "off", provider: "Coinbase Exchange", symbols: 0, stored: 0 };
  const minute = now.getUTCMinutes();
  const frames: TF[] = [];
  if (minute % 5 === 0) frames.push("M5");
  if (minute % 15 === 0) frames.push("M15");
  if (minute === 0) frames.push("H1");
  let stored = 0;
  const failures: string[] = [];
  for (const tf of frames) {
    try {
      const duration = DURATION[tf]!;
      const end = Math.floor(now.getTime() / duration) * duration;
      const start = end - duration * 300;
      const rows = await fetchCandles(tf, start, end, now.getTime());
      if (rows.length) {
        await must(db.from("market_candles").upsert(rows, { onConflict: "symbol,tf,t", ignoreDuplicates: true }), "store Coinbase " + tf + " candles");
        stored += rows.length;
      }
      if (tf === "H1") {
        const { data: hourly, error: hourlyError } = await db.from("market_candles").select("t,o,h,l,c,v")
          .eq("symbol", "BTCUSD").eq("tf", "H1").gte("t", new Date(end - 4 * H4_MS).toISOString()).lt("t", new Date(end).toISOString()).order("t");
        if (hourlyError) throw new Error("load H1 for H4 aggregation: " + hourlyError.message);
        const h4 = aggregateH4(hourly ?? []);
        if (h4.length) await must(db.from("market_candles").upsert(h4, { onConflict: "symbol,tf,t", ignoreDuplicates: true }), "store Coinbase-derived H4 candles");
      }
    } catch (error) { failures.push(tf + ": " + (error instanceof Error ? error.message : String(error))); }
  }
  const status = failures.length ? (stored ? "partial" : "error") : "ok";
  await db.from("worker_heartbeats").upsert({ worker: "crypto_market_data", status, last_seen: now.toISOString(),
    info: { provider: "Coinbase Exchange BTC-USD", symbols: ["BTCUSD"], timeframes: frames, stored,
      scope: "private_research_only", end_user_delivery: false, failures, at: now.toISOString() } });
  if (failures.length) throw new Error("Coinbase BTCUSD ingestion: " + failures.join("; "));
  return { status, provider: "Coinbase Exchange BTC-USD", symbols: 1, timeframes: frames, stored };
}
