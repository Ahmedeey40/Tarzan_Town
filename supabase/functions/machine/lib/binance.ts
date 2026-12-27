// Public Binance Spot candle ingestion. No API key or paid subscription is required.
// Only closed candles are stored; the symbol universe is database-managed, never mocked in code.
import type { DB } from "./db.ts";
import { must } from "./db.ts";
import type { TF } from "../engine/types.ts";

const SOURCE = "binance_public";
const BASE = "https://data-api.binance.vision/api/v3/klines";
const INTERVAL: Record<TF,string> = { M1:"1m", M5:"5m", M15:"15m", M30:"30m", H1:"1h", H4:"4h", D1:"1d" };

export function dueCryptoFrames(now: Date): TF[] {
  const minute = now.getUTCMinutes();
  const hour = now.getUTCHours();
  const out: TF[] = [];
  if (minute % 5 === 0) out.push("M5");
  if (minute % 15 === 0) out.push("M15");
  if (minute === 0 || minute === 30) out.push("M30");
  if (minute === 0) out.push("H1");
  if (minute === 0 && hour % 4 === 0) out.push("H4");
  if (minute === 0 && hour === 0) out.push("D1");
  return out;
}

type Kline = [number, string, string, string, string, string, number, ...unknown[]];

export function parseKlineRows(payload: unknown, symbol: string, tf: TF, nowMs: number) {
  if (!Array.isArray(payload)) throw new Error("Invalid Binance kline payload");
  return (payload as Kline[]).filter((k) =>
    Array.isArray(k) && Number.isFinite(Number(k[0])) && Number.isFinite(Number(k[6])) && Number(k[6]) < nowMs &&
    [k[1],k[2],k[3],k[4],k[5]].every((v)=>Number.isFinite(Number(v))) &&
    Number(k[2]) >= Number(k[3]) && Number(k[2]) >= Math.max(Number(k[1]),Number(k[4])) &&
    Number(k[3]) <= Math.min(Number(k[1]),Number(k[4]))
  ).map((k)=>({
    symbol, tf, t:new Date(Number(k[0])).toISOString(),
    o:Number(k[1]), h:Number(k[2]), l:Number(k[3]), c:Number(k[4]), v:Number(k[5]), sp:0, source:SOURCE,
  }));
}

export async function storeCryptoWindows(db: DB, now: Date): Promise<Record<string, unknown>> {
  const instruments = await must(db.from("market_instruments")
    .select("symbol").eq("asset_class", "crypto").eq("enabled", true).order("priority").limit(30), "load crypto instruments") as {symbol:string}[];
  if (!instruments.length) {
    await db.from("worker_heartbeats").upsert({ worker:"crypto_market_data", status:"off", last_seen:now.toISOString(), info:{reason:"No enabled crypto instruments in market_instruments."} });
    return { status:"no_instruments", symbols:0, stored:0 };
  }
  const frames = dueCryptoFrames(now);
  if (!frames.length) return { status:"not_due", symbols:instruments.length, stored:0 };
  const {data: beat} = await db.from("worker_heartbeats").select("info").eq("worker","crypto_market_data").maybeSingle();
  const previous = (beat?.info ?? {}) as Record<string,unknown>;
  const cursor = Number.isInteger(previous.cursor) && Number(previous.cursor) >= 0 ? Number(previous.cursor) % instruments.length : 0;
  // Rotate a small batch each cron tick so a larger admin-managed universe never exceeds the Edge Function budget.
  const batch = Array.from({length:Math.min(4,instruments.length)},(_,i)=>instruments[(cursor+i)%instruments.length]);
  const nextCursor = (cursor + batch.length) % instruments.length;
  const tasks = batch.flatMap((instrument)=>frames.map((tf)=>({instrument,tf})));
  let stored = 0;
  let next = 0;
  const failures: {symbol:string;tf:TF;error:string}[] = [];
  const worker = async () => {
    while (next < tasks.length) {
      const task = tasks[next++];
      const {instrument,tf} = task;
      if (!/^[A-Z0-9]{5,24}$/.test(instrument.symbol)) {
        failures.push({symbol:instrument.symbol,tf,error:"Invalid exchange symbol"});
        continue;
      }
      try {
        const url = new URL(BASE);
        url.searchParams.set("symbol", instrument.symbol);
        url.searchParams.set("interval", INTERVAL[tf]);
        url.searchParams.set("limit", "500");
        const response = await fetch(url, { headers:{accept:"application/json"}, signal:AbortSignal.timeout(8_000) });
        if (!response.ok) throw new Error(`Binance HTTP ${response.status}`);
        const payload: unknown = await response.json();
        const rows = parseKlineRows(payload, instrument.symbol, tf, now.getTime());
        for(let offset=0;offset<rows.length;offset+=500) {
          await must(db.from("market_candles").upsert(rows.slice(offset,offset+500),{onConflict:"symbol,tf,t",ignoreDuplicates:true}),"store Binance crypto candles");
        }
        stored += rows.length;
      } catch(error) {
        failures.push({symbol:instrument.symbol,tf,error:error instanceof Error?error.message:String(error)});
      }
    }
  };
  await Promise.all(Array.from({length:Math.min(6,tasks.length)},()=>worker()));
  const status = failures.length ? (stored ? "partial" : "error") : "ok";
  await db.from("worker_heartbeats").upsert({
    worker:"crypto_market_data",status,last_seen:now.toISOString(),
    info:{provider:"Binance Public Spot API",symbols:instruments.length,batch:batch.map(x=>x.symbol),cursor:nextCursor,timeframes:frames,stored,failures:failures.slice(0,20),at:now.toISOString()},
  });
  if(failures.length) throw new Error(`Binance ingestion had ${failures.length} symbol/timeframe failures; ${stored} candles stored. First: ${failures[0].symbol} ${failures[0].tf}: ${failures[0].error}`);
  return {status,provider:"Binance Public Spot API",symbols:instruments.length,batch:batch.map(x=>x.symbol),cursor:nextCursor,timeframes:frames,stored};
}
