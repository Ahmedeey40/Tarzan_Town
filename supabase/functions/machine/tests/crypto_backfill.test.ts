import { backfillWindow } from "../lib/crypto_backfill.ts";
import { parseCoinbaseCandles } from "../lib/coinbase.ts";
import { assert } from "./assert.ts";

Deno.test("BTCUSD backfill window is UTC-aligned and bounded to 120 days", () => {
  const now = Date.parse("2026-12-27T12:07:43.000Z");
  const window = backfillWindow(now, "M5", 120);
  assert(window.targetEnd === Date.parse("2026-12-27T12:05:00.000Z"), "target end must align to the last closed M5 boundary");
  assert(window.start === window.targetEnd - 120 * 86_400_000, "history start must be exactly 120 days earlier");
});

Deno.test("Coinbase BTC-USD historical request respects the 300-candle window", async () => {
  const now = Date.now();
  const end = Math.floor(now / 300_000) * 300_000;
  const start = end - 30 * 60_000;
  const url = new URL("https://api.exchange.coinbase.com/products/BTC-USD/candles");
  url.searchParams.set("granularity", "300");
  url.searchParams.set("start", new Date(start).toISOString());
  url.searchParams.set("end", new Date(end).toISOString());
  const response = await fetch(url, { headers: { "user-agent": "TarzanTown-Private-Research-Test/1.0" }, signal: AbortSignal.timeout(12_000) });
  assert(response.ok, `Coinbase historical API HTTP ${response.status}`);
  const rows = parseCoinbaseCandles(await response.json(), "M5", now, start, end);
  assert(rows.length >= 4, "historical query should return closed BTC-USD candles");
  assert(rows.every((row) => Date.parse(row.t) >= start && Date.parse(row.t) < end), "candles must remain inside the requested UTC window");
});
