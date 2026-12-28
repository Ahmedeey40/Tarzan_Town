# Machine 2 research — SMC models (written 2026-12-28, before any test of these rules)

Source of the ideas: the owner's "25 Smart Money Concepts & Price Action" chart (BOS, CHoCH/MSS, order blocks, FVG,
sell-/buy-side liquidity, SFP, breaker, premium/discount, liquidity sweep, OTE, order flow, external/internal liquidity,
Asian range sweep, imbalance). Each model below combines a few of those concepts into one fixed rule set.

## Shared frame (all five models)

- **Order flow (bias):** the last structure break on H4 and on D1 (BOS/CHoCH, swings of 2 candles each side, confirmed
  candles only) both point the same way. Buys only in bullish order flow, sells only in bearish.
- **Classifications:** SCALP = M30 entries (H4 / D1), one target 2R. NORMAL = H1 entries (H4 / D1), one target 3R.
- **Room:** the nearest external liquidity against the trade (unbroken D1 swings, previous week high/low) must be at least
  the target away, else NO TRADE.
- **Shared checks:** stop 0.5–3 × ATR, spread + slippage ≤ 5% of risk, one position per classification, no new trade in
  the last hour of the gold week, stop first inside a candle, only the stop on the fill candle.

## Models (buy side; sells are the mirror)

1. **SWEEP-MSS-FVG** — within the last 10 candles one candle took sell-side liquidity (its low went below the lowest low
   of the 20 candles before it) and closed back above that level; now the entry timeframe breaks structure upward
   (BOS/CHoCH) from a leg whose low is that sweep; the move left a bullish fair value gap after the sweep. Limit entry at
   the middle of the newest such gap for up to 6 candles; stop below the sweep low − 0.1 × ATR.
2. **OB-OTE** — the entry timeframe makes a bullish BOS (continuation). Impulse leg = leg low → highest high up to the
   break. The bullish order block of the leg (last down candle at the leg start) must overlap the 61.8–78.6% retracement
   zone. Limit entry at the 70.5% retracement for up to 12 candles; stop below the leg low − 0.1 × ATR.
3. **SFP-EXTERNAL** — a candle trades below external sell-side liquidity (the last confirmed H4 swing low or the previous
   day low) and closes back above it (swing failure). Market entry at the next open; stop below that candle's low −
   0.1 × ATR.
4. **ASIA-SWEEP-MSS** — during the London session, after the Asian range is complete, price has traded below the Asian
   low and the entry timeframe now breaks structure upward and closes back above the Asian low. Market entry; stop
   below the lowest low since the Asian session ended − 0.1 × ATR.
5. **BREAKER-RETEST** — within the last 20 candles the entry timeframe made a bullish CHoCH (the broken swing high
   becomes a breaker/flip level). Price comes back to that level (low within 0.1 × ATR of it) and the candle closes
   bullish above it. Market entry; stop below that candle's low − 0.1 × ATR. One trade per CHoCH.

## Test protocol (fixed now)

- XAUUSD: train 2017-01-19 → 2021-12-31, validation 2022-01-01 → 2023-12-31, out-of-sample 2024-01-01 → 2026-10-31.
- Selection on **train only**, per classification: the model with the highest profit factor and at least 30 trades;
  it must also be positive on train, otherwise the classification has no candidate.
- The selected model is then run once on validation and out-of-sample. Acceptance: both net R > 0 and PF ≥ 1.10,
  max drawdown ≤ 25R, at least 30 trades per segment. BTCUSD then runs the same model unchanged (2021-03 → 2026-12).
- Every model's train result is reported, selected or not.
