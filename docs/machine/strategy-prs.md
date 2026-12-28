# Machine 2 research — PRS: Premium / Discount Range Structure (written 2026-12-28, before any test)

No indicator: every decision uses candle highs, lows and closes (dealing ranges, premium / discount, breaks of recent
highs). ATR is only the stop buffer and the shared stop-size check. From the owner's chart: #15 Premium zone, #16 Discount
zone, #1 BOS, #20/21 order flow.

## Rules (buy; sell is the mirror)

1. **Order flow from the ranges.** D1: the last close is in the premium half of the last 20 D1 candles' range (above its
   middle). H4: the last close is in the premium half of the last 50 H4 candles' range. Both must hold (bearish: both in
   the discount half).
2. **Pullback into discount.** On the entry timeframe, within the last 10 candles price traded at or below the middle of
   the last 20 entry candles' range (a pullback into discount of the recent range), while every one of those 10 candles
   closed above the middle of the last 50 entry candles' range (the larger structure held).
3. **Confirmation (BOS of the pullback).** The candle closes above the highest high of the previous 3 candles and above
   the middle of the 20-candle range; the previous candle had not already done so (first break only).
4. **Stop.** Below the lowest low of the last 10 candles and the signal candle, minus 0.1 × ATR (0.5–3 × ATR allowed).
5. **Target.** SCALP: M30 entries (H4 / D1), one target 2R. NORMAL: H1 entries (H4 / D1), one target 3R.
6. Shared: cost ≤ 5% of risk, one position per classification, no new trade in the last hour of the gold week, signal
   at the candle close, not sent if price moved more than 0.3R before sending (live).

## Variants decided on the training period only

- **PRS-A:** rules 1–6.
- **PRS-B:** rules 1–6 plus the room rule: the nearest major opposite liquidity (unbroken D1 swings, previous week
  high/low) must be at least the target away.

Protocol: XAUUSD train 2017-01-19 → 2021-12-31 chooses per classification the variant with the higher profit factor
(≥ 30 trades, positive). The chosen variant runs once on validation 2022–2023 and out-of-sample 2024-01 → 2026-10;
acceptance: both net R > 0, PF ≥ 1.10, drawdown ≤ 25R, ≥ 30 trades per segment. BTCUSD then runs it unchanged.

**Honest caveat:** PRS has the same shape as Machine 1's Trend Pullback (trend → pullback → break of the last 3 candles),
whose full-period results were seen; only its trend and pullback definitions differ (price ranges instead of EMAs).

## Result (2026-12-28)

Train selection (2017–2021): PRS-A for both classifications (SCALP PF 1.06, +5.3R, 161 trades; NORMAL PF 1.02, +2.0R,
165 trades). PRS-B: SCALP PF 1.00, NORMAL PF 0.87.

| PRS-A | Validation 2022–2023 | Out-of-sample 2024-01 → 2026-10 |
|---|---|---|
| XAUUSD SCALP M30 2R | 146 trades, PF 0.84, −14.6R | 262 trades, PF 1.26, +37.2R |
| XAUUSD NORMAL H1 3R | 109 trades, PF 0.84, −12.0R | 142 trades, PF 1.62, +51.1R |

BTCUSD unchanged (2021-03 → 2026-12): SCALP −34.5R (PF 0.85), NORMAL −27.1R (PF 0.88).
Validation is negative and BTCUSD loses: **PRS-1 is rejected for customer signals.** Its profit comes almost only from
2025–2026; drawdowns 31–37R.
