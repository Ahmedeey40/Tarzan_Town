// biquote.io: free MetaTrader 5 prices (no key). Only rolling windows of recent candles, so the engine stores
// every closed candle it sees; over time this becomes the history after the AlgoSpecial archive ends.
import type { TF } from "../engine/types.ts";
import { must, type DB } from "./db.ts";

export const SOURCE = "biquote";
const BASE = () => Deno.env.get("BIQUOTE_BASE") ?? "https://biquote.io";
const INTERVAL: Record<TF, string> = { M1: "1m", M5: "5m", M15: "15m", M30: "30m", H1: "1h", H4: "4h", D1: "1d" };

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

/** Which timeframes to refresh this minute: M1 every minute, M5–M30 every 5 minutes, H1–D1 every 15 minutes. */
export function dueTimeframes(now: Date): TF[] {
  const minute = now.getUTCMinutes();
  const out: TF[] = ["M1"];
  if (minute % 5 === 0) out.push("M5", "M15", "M30");
  if (minute % 15 === 0) out.push("H1", "H4", "D1");
  return out;
}
