import { parseKlineRows } from "../lib/binance.ts";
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
