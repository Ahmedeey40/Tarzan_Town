// BiQuote exposes rolling BTCUSD OHLC windows; a 120-day archive is not guaranteed.
 // Keep this worker explicit and fail closed instead of inventing historical candles.
import type { DB } from "./db.ts";
import { heartbeat } from "./db.ts";

export async function runCryptoBackfill(db: DB, now: Date) {
  const reason = "BiQuote BTCUSD currently provides rolling OHLC windows only; a complete 120-day historical archive is not verified. Historical backfill is paused rather than advancing empty ranges or fabricating candles.";
  await heartbeat(db, "crypto_historical_backfill", "warning", {
    provider: "BiQuote BTCUSD", source: "biquote", status: "rolling_window_only",
    history_backfill: false, reason, at: now.toISOString(),
  });
  return { status: "limited", requests: 0, completed: 0, history_backfill: false, reason };
}
