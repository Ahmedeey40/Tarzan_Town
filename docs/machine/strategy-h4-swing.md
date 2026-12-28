# Machine 2 research — H4S: H4 swing structure (written 2026-12-28, before any test; H4 entries never tested before)

No indicator: swings, structure breaks and dealing ranges from candle highs, lows and closes. ATR is only the stop buffer
and the shared stop-size check. Classification: NORMAL (swing) on H4 entries, D1 bias. Machine 2 offers no SCALP unless a
short-term model passes its own test.

## Rules (buy; sell is the mirror)

1. **D1 bias.** Variant A: the last D1 structure break (BOS/CHoCH) was upward. Variant B: the last D1 close is in the
   premium half of the last 20 D1 candles' range.
2. **H4 impulse and dealing range.** The newest confirmed H4 swing high came after the newest confirmed H4 swing low (an
   up-leg). Its middle = (swing high + swing low) / 2.
3. **Pullback into discount.** Within the last 6 H4 candles price traded at or below that middle, and no H4 candle closed
   below the swing low (structure held).
4. **Confirmation (BOS of the pullback).** The H4 candle closes above the highest high of the previous 3 H4 candles; the
   previous candle had not already done so (first break only).
5. **Stop.** Below the lowest low of the last 6 candles and the signal candle, minus 0.1 × ATR (0.5–3 × ATR allowed).
6. **Target.** One fixed target: 3R or 4R (variant). Time limit 120 h; gold closes before the weekly close.
7. Shared: cost ≤ 5% of risk, one position at a time, signal at the candle close, not sent if price moved > 0.3R.

## Protocol (fixed now)

Four variants: bias A/B × target 3R/4R. XAUUSD train 2017-01-19 → 2021-12-31 picks the one with the highest profit
factor (≥ 30 trades, positive). It then runs once on validation 2022–2023 and out-of-sample 2024-01 → 2026-10.
Acceptance: both net R > 0, PF ≥ 1.10, drawdown ≤ 25R, and at least 20 trades per segment (H4 trades less often).
BTCUSD then runs the chosen variant unchanged (2021-03 → 2026-12) and must not lose.

## Result (2026-12-28)

Train 2017–2021 (XAUUSD H4): bias A 3R PF 0.90 (−4.3R), bias A 4R PF 0.98 (−0.7R), bias B 3R PF 1.04 (+1.4R),
**bias B 4R PF 1.14 (+5.0R, 92 trades) — selected.**

| H4S-1 bias B 4R | Validation 2022–2023 | Out-of-sample 2024-01 → 2026-10 |
|---|---|---|
| XAUUSD | 38 trades, PF 0.67, −6.6R | 59 trades, PF 1.30, +8.0R |

Validation is negative: **H4S-1 is rejected for customer signals.**
