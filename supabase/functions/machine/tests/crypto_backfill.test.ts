import { backfillWindow, nextBackfillCursor } from "../lib/crypto_backfill.ts";
import { parseKlineRows } from "../lib/binance.ts";
import { assert } from "./assert.ts";

Deno.test("Crypto backfill window is UTC-aligned and bounded to 120 days", () => {
  const now = Date.parse("2026-12-27T12:07:43.000Z");
  const window = backfillWindow(now, "M5", 120);
  assert(window.targetEnd === Date.parse("2026-12-27T12:05:00.000Z"), "target end must align to the last closed M5 boundary");
  assert(window.start === window.targetEnd - 120 * 86_400_000, "history start must be exactly 120 days earlier");
});

Deno.test("Crypto backfill cursor advances exactly one timeframe after last candle open", () => {
  const last = Date.parse("2026-12-27T12:00:00.000Z");
  assert(nextBackfillCursor(last, "M5") === last + 300_000, "M5 cursor should advance by five minutes");
  assert(nextBackfillCursor(last, "M15") === last + 900_000, "M15 cursor should advance by fifteen minutes");
  assert(nextBackfillCursor(last, "H1") === last + 3_600_000, "H1 cursor should advance by one hour");
  assert(nextBackfillCursor(last, "H4") === last + 14_400_000, "H4 cursor should advance by four hours");
});

Deno.test("Binance historical klines endpoint accepts bounded startTime/endTime requests", async () => {
  const now = Date.now();
  const end = Math.floor(now / 300_000) * 300_000;
  const start = end - 30 * 60_000;
  const url = new URL("https://data-api.binance.vision/api/v3/klines");
  url.searchParams.set("symbol", "BTCUSDT");
  url.searchParams.set("interval", "5m");
  url.searchParams.set("startTime", String(start));
  url.searchParams.set("endTime", String(end - 1));
  url.searchParams.set("limit", "1000");
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  assert(response.ok, `Binance historical API HTTP ${response.status}`);
  const payload: unknown = await response.json();
  const rows = parseKlineRows(payload, "BTCUSDT", "M5", now);
  assert(rows.length >= 4, "historical query should return closed candles inside the requested range");
  assert(rows.every((row) => Date.parse(row.t) >= start && Date.parse(row.t) < end), "historical candles must stay inside the requested UTC window");
});
