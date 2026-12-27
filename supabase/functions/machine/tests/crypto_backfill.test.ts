import { backfillWindow, nextBackfillCursor } from "../lib/crypto_backfill.ts";
import { assert } from "./assert.ts";

Deno.test("Crypto backfill window is UTC-aligned and bounded to 60 days", () => {
  const now = Date.parse("2026-12-27T12:07:43.000Z");
  const window = backfillWindow(now, "M5", 60);
  assert(window.targetEnd === Date.parse("2026-12-27T12:05:00.000Z"), "target end must align to the last closed M5 boundary");
  assert(window.start === window.targetEnd - 60 * 86_400_000, "history start must be exactly 60 days earlier");
});

Deno.test("Crypto backfill cursor advances exactly one timeframe after last candle open", () => {
  const last = Date.parse("2026-12-27T12:00:00.000Z");
  assert(nextBackfillCursor(last, "M5") === last + 300_000, "M5 cursor should advance by five minutes");
  assert(nextBackfillCursor(last, "M15") === last + 900_000, "M15 cursor should advance by fifteen minutes");
  assert(nextBackfillCursor(last, "H1") === last + 3_600_000, "H1 cursor should advance by one hour");
  assert(nextBackfillCursor(last, "H4") === last + 14_400_000, "H4 cursor should advance by four hours");
});
