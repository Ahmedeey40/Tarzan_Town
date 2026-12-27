import { dueCryptoFrames, parseKlineRows } from "../lib/binance.ts";
import { assert } from "./assert.ts";

Deno.test("Binance parser stores only valid, fully closed UTC candles", () => {
  const now = Date.UTC(2026, 11, 27, 12, 0, 0);
  const payload = [
    [now - 600_000, "100", "105", "99", "104", "12.5", now - 300_001],
    [now - 300_000, "104", "108", "103", "107", "9", now + 299_999],
    [now - 900_000, "100", "99", "98", "101", "2", now - 600_001],
  ];
  const rows = parseKlineRows(payload, "BTCUSDT", "M5", now);
  assert(rows.length === 1, "open or malformed candles must not be stored");
  assert(rows[0].symbol === "BTCUSDT" && rows[0].tf === "M5", "instrument metadata mismatch");
  assert(rows[0].t === new Date(now - 600_000).toISOString(), "candle timestamp must be UTC ISO");
  assert(rows[0].h === 105 && rows[0].l === 99 && rows[0].c === 104, "OHLC values changed");
});

Deno.test("Binance parser rejects non-array API errors", () => {
  let threw = false;
  try { parseKlineRows({ code: -1003, msg: "rate limited" }, "BTCUSDT", "M5", Date.now()); }
  catch { threw = true; }
  assert(threw, "an API error object must not be treated as candle data");
});

Deno.test("Binance public API connectivity returns real BTCUSDT candles", async () => {
  const url = new URL("https://data-api.binance.vision/api/v3/klines");
  url.searchParams.set("symbol", "BTCUSDT");
  url.searchParams.set("interval", "5m");
  url.searchParams.set("limit", "3");
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  assert(response.ok, `Binance public API HTTP ${response.status}`);
  const payload: unknown = await response.json();
  const rows = parseKlineRows(payload, "BTCUSDT", "M5", Date.now());
  assert(rows.length > 0, "Binance returned no fully closed BTCUSDT M5 candles");
  assert(rows.every((row) => row.symbol === "BTCUSDT" && row.source === "binance_public"), "provider metadata mismatch");
});


Deno.test("Crypto candle scheduler respects exact UTC timeframe boundaries", () => {
  const at00 = dueCryptoFrames(new Date("2026-12-27T00:00:00.000Z"));
  assert(at00.join(",") === "M5,M15,M30,H1,H4,D1", "midnight UTC must schedule all due frames");
  const at15 = dueCryptoFrames(new Date("2026-12-27T01:15:00.000Z"));
  assert(at15.join(",") === "M5,M15", "quarter-hour must not fetch M30/H1/H4/D1");
  const at30 = dueCryptoFrames(new Date("2026-12-27T02:30:00.000Z"));
  assert(at30.join(",") === "M5,M15,M30", "half-hour must schedule M30");
  const atHour = dueCryptoFrames(new Date("2026-12-27T03:00:00.000Z"));
  assert(atHour.join(",") === "M5,M15,M30,H1", "hour boundary must schedule H1 but not H4");
  const atFourHours = dueCryptoFrames(new Date("2026-12-27T04:00:00.000Z"));
  assert(atFourHours.includes("H4") && !atFourHours.includes("D1"), "four-hour boundary must schedule H4 only");
});
