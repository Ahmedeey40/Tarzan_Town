# Machine 2 — SMC-HTF-2 (SMC-HTF-1 + a clear rejection at the OB / FVG where liquidity was swept)

Status: **research**. Rules fixed on 2026-12-28 (17:20 Somalia / 09:20 New York) before any test, from the admin's message
with four TradingView screenshots (XAUUSD 15m, structure labelled bos / ChoCh, OB and FVG boxes, a swept high marked
with a white line, the position tool from the entry): "where the rejection or the sweep happened, a clear rejection
found at an OB or an FVG — the two must line up".

SMC-HTF-1 (`strategy-smc-htf.md`) is unchanged and stays the live admin-only forward test; this file only adds two
switches to it. With both switches off the engine is SMC-HTF-1 exactly (the live scanner test checks this).

## Streams

| Stream | Confirmation and entry candle | Target |
|---|---|---|
| SCALP | M5 | 2R |
| NORMAL | M15 | 3R |

Higher bias: none (the forward-test setting).

## Rules (buy; sell is the mirror). Closed candles only, no look-ahead

Everything of SMC-HTF-1 (4H zones, first visit, sweep of an H1 swing inside the zone, entry-timeframe CHoCH close,
room to the next 4H liquidity, stop and target), plus:

A. **Zone kind** (`kinds`):
   - `ob_fvg`: only `OB/4H` and `FVG/4H` zones (the admin's "OB or FVG");
   - `all`: `OB/4H`, `FVG/4H` and `BBR/4H` as in SMC-HTF-1.
B. **Clear rejection at the sweep** (`reject: candle`). Among the candle that made the leg low (the sweep) and the next two
   entry candles, never after the CHoCH candle, at least one shows the rejection:
   1. the sweep candle itself closes back above the swept H1 swing low (the low was taken by a wick only: reclaim), or
   2. a bullish pin bar (engine `pinBar`: lower wick ≥ 2 × body and ≥ 60% of the range, close in the top 40%), or
   3. a bullish engulfing candle (engine `engulfing`).
C. **One entry per zone:** the first CHoCH after the zone was touched that meets SMC-HTF-1 rule 2 **and** rule B.

## Engineering constants

As SMC-HTF-1: stop 0.5–6 ATR (SCALP) / 0.5–4 ATR (NORMAL); entry cost ≤ 5% of risk; one open trade per stream; costs
XAUUSD candle spread ≥ $0.15 + $0.03 slippage.

## Protocol

- 2 variants per stream (`kinds` = `ob_fvg` or `all`, both with `reject: candle`). Train 2017-01-19 → 2021-12-31 selects
  the variant with the highest net R among those with ≥ 30 trades; if none qualifies or none is positive, the stream is
  rejected without looking further.
- The selected variant runs once on validation 2022–2023 and out-of-sample 2024-01 → 2026-10-31. Acceptance in both:
  net R > 0, profit factor ≥ 1.10, max drawdown ≤ 25R, ≥ 30 trades.
- Reported for information only (they decide nothing): every segment of both variants, and the same rows of SMC-HTF-1
  SCALP for comparison.
- This is Machine 2's 13th model on the same 2017–2026 data. Expected weakness, written before the test: SMC-HTF-1 had
  only 11 SCALP train trades, and a rejection filter can only remove trades, so the train count rule will most likely
  reject it again. The live machine stays SMC-HTF-1 unless the admin decides otherwise after the results; any switch
  restarts the two-week admin-only forward test.

## Results (2026-12-28, run after the rules above were fixed) — **rejected by the trade-count rule**

Train 2017-01-19 → 2021-12-31, XAUUSD, bias none, `reject: candle`: no variant reached 30 trades.

| Variant | SCALP M5 2R | NORMAL M15 3R |
|---|---|---|
| `ob_fvg` | 6 trades, WR 66.7%, PF 2.88, +3.8R | 4 trades, PF 2.91, +2.3R |
| `all` | 7 trades, WR 71.4%, PF 3.82, +5.7R | 4 trades, PF 2.91, +2.3R |

For information only (they decide nothing), with SMC-HTF-1 (same streams, no rejection switch) beside it:

| Stream | Validation 2022–2023 | Out-of-sample 2024 → 2026-10 | All years |
|---|---|---|---|
| SCALP `ob_fvg` + rejection | 8 trades, PF 0.28, −5.1R | 67 trades, WR 38.8%, PF 1.26, +10.4R, DD 5.1R | 81 trades, PF 1.19, +9.2R, DD 9.0R |
| SCALP `all` + rejection | 10 trades, PF 0.84, −1.1R | 73 trades, WR 38.4%, PF 1.23, +10.4R, DD 7.1R | 90 trades, PF 1.28, +14.9R, DD 7.1R |
| SCALP SMC-HTF-1 | 12 trades, PF 0.98, −0.2R | 109 trades, WR 39.4%, PF 1.26, +16.9R, DD 9.2R | 132 trades, PF 1.27, +21.3R, DD 9.2R |
| NORMAL + rejection (both) | 5 trades, −5.0R | 12 trades, PF 0.59, −4.1R | 21 trades, PF 0.58, −6.8R |
| NORMAL SMC-HTF-1 | 7 trades, −7.0R | 19 trades, PF 0.92, −1.2R | 31 trades, PF 0.82, −4.1R |

Rejections seen on the SCALP `all` trades: pin bar 37, wick sweep closed back 26, engulfing 27 (a trade can match the
first one found only).

Reading: the rejection filter removes about a third of the SMC-HTF-1 setups without raising the win rate (≈ 38–40% in
both) or the profit factor, so it costs R rather than adding quality. The live admin-only forward test stays SMC-HTF-1;
the two switches remain in the engine (off) for the record.
