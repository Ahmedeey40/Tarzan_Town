import { aggregateH4, parseCoinbaseCandles } from "../lib/coinbase.ts";
import { assert } from "./assert.ts";

Deno.test("Coinbase parser stores valid, fully closed BTC-USD candles in UTC order", () => {
  const now = Date.UTC(2026, 11, 27, 12, 0, 0);
  const payload = [
    [Math.floor((now - 300_000) / 1000), 103, 108, 104, 107, 9],
    [Math.floor((now - 600_000) / 1000), 99, 105, 100, 104, 12.5],
    [Math.floor(now / 1000), 106, 109, 107, 108, 2],
    [Math.floor((now - 900_000) / 1000), 98, 97, 99, 101, 2],
  ];
  const rows = parseCoinbaseCandles(payload, "M5", now, now - 900_000, now);
  assert(rows.length === 2, "only valid closed candles inside the requested range should be stored");
  assert(rows[0].symbol === "BTCUSD" && rows[0].tf === "M5", "instrument metadata mismatch");
  assert(rows[0].t === new Date(now - 600_000).toISOString(), "candles must be oldest-first UTC ISO");
  assert(rows[0].h === 105 && rows[0].l === 99 && rows[0].c === 104, "Coinbase OHLC mapping changed");
  assert(rows.every((row) => row.source === "coinbase_exchange"), "provider source must be explicit");
});

Deno.test("Coinbase parser rejects non-array API errors", () => {
  let threw = false;
  try { parseCoinbaseCandles({ message: "rate limited" }, "M5", Date.now()); } catch { threw = true; }
  assert(threw, "an API error object must not be treated as candle data");
});

Deno.test("Coinbase hourly candles aggregate only complete UTC H4 bars", () => {
  const start = Date.parse("2026-12-27T08:00:00.000Z");
  const hourly = Array.from({ length: 4 }, (_, i) => ({
    t: new Date(start + i * 3_600_000).toISOString(), o: 100 + i, h: 110 + i,
    l: 90 + i, c: 105 + i, v: 2 + i,
  }));
  const bars = aggregateH4(hourly);
  assert(bars.length === 1, "four consecutive hourly bars should create one H4 candle");
  assert(bars[0].symbol === "BTCUSD" && bars[0].tf === "H4", "derived candle identity mismatch");
  assert(bars[0].o === 100 && bars[0].c === 108 && bars[0].h === 113 && bars[0].l === 90 && bars[0].v === 14,
    "derived H4 OHLCV aggregation is incorrect");
  assert(aggregateH4(hourly.slice(0, 3)).length === 0, "incomplete H4 windows must be omitted");
});

Deno.test("Coinbase Exchange public API returns real BTC-USD candles", async () => {
  const now = Date.now();
  const end = Math.floor(now / 300_000) * 300_000;
  const start = end - 30 * 60_000;
  const url = new URL("https://api.exchange.coinbase.com/products/BTC-USD/candles");
  url.searchParams.set("granularity", "300");
  url.searchParams.set("start", new Date(start).toISOString());
  url.searchParams.set("end", new Date(end).toISOString());
  const response = await fetch(url, { headers: { "user-agent": "TarzanTown-Private-Research-Test/1.0" }, signal: AbortSignal.timeout(12_000) });
  assert(response.ok, `Coinbase public API HTTP ${response.status}`);
  const rows = parseCoinbaseCandles(await response.json(), "M5", now, start, end);
  assert(rows.length > 0, "Coinbase returned no closed BTC-USD M5 candles");
  assert(rows.every((row) => row.symbol === "BTCUSD" && row.source === "coinbase_exchange"), "provider/symbol metadata mismatch");
});
