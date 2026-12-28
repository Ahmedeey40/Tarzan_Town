# Machine 2 — DRAW-1 (trade toward a fresh 4H zone: the draw on liquidity)

Status: **research**. Rules fixed on 2026-12-28 (18:15 Somalia / 10:15 New York) before any test, from the admin's
question while LIQUIDITY HUNTER waited for a fresh SELL FVG/4H above price: "while it waits for the 4H FVG, the move in
between is a good buy opportunity". The fresh 4H zone is the magnet; the trade rides toward it and exits at its near edge.

Difference from SMC-L2L-1 (rejected): the target is only a **fresh, untouched 4H OB/FVG** on the other side (not any
pool), the nearest H1 swing high on the way must sit **in that zone** (no H1 high in between), and the entry needs a
sell-side sweep + CHoCH (no zone required under the entry).

## Streams

| Stream | Confirmation and entry candle | Minimum target |
|---|---|---|
| SCALP | M5 | 2R |
| NORMAL | M15 | 3R |

## Rules (buy; sell is the mirror). Closed candles only, no look-ahead

Structure = the engine's (fractal swings 2/2, close beyond the last swing = break, against the trend = CHoCH).

1. **Magnet.** A 4H **supply** zone (`OB/4H` or `FVG/4H`, as built for SMC-HTF-1) made within the last 60 4H candles,
   never touched since: no closed 4H candle and no entry candle after the last 4H close reached its bottom (and so none
   closed through it). Its bottom is above the entry. The nearest such zone (lowest bottom) is the magnet.
2. **Liquidity at the magnet.** The nearest known H1 swing high above the entry (among the last 20) lies inside the
   magnet: from 0.25 × 4H ATR(14) below its bottom to 0.25 × 4H ATR above its top. So no H1 high stands in between.
3. **Sweep + CHoCH.** The entry timeframe prints a CHoCH up on this candle's close; its leg low is at most 16 entry
   candles old and below the last H1 swing low known before it (sell-side liquidity taken).
4. **Target and room.** Target = the magnet's bottom. Stop = leg low − 0.1 × ATR(14) of the entry timeframe. The target
   must be at least 2R (SCALP) / 3R (NORMAL) away; one target, no partials, no break-even.
5. **One entry per magnet:** only the first CHoCH that meets rules 2–4 for that zone.
6. **Variant `bias`:** `none` (any side) or `D1` (the D1 structure trend, D1 built from H1 in UTC days, must point the
   trade way).

## Engineering constants (as SMC-HTF-1)

Stop 0.5–6 ATR (SCALP) / 0.5–4 ATR (NORMAL); entry cost ≤ 5% of risk; one open trade per stream; max hold 24 hours;
closed before the weekend; costs XAUUSD candle spread ≥ $0.15 + $0.03 slippage. No news filter (as the research runs).

## Protocol

- 2 variants per stream (`bias` none / D1). Train 2017-01-19 → 2021-12-31 selects the variant with the highest net R
  among those with ≥ 30 trades; if none qualifies or none is positive, the stream is rejected without looking further.
- The selected variant runs once on validation 2022–2023 and out-of-sample 2024-01 → 2026-10-31. Acceptance in both:
  net R > 0, profit factor ≥ 1.10, max drawdown ≤ 25R, ≥ 30 trades.
- Information only (decides nothing): every segment of both variants.
- Machine 2's 14th model on the same 2017–2026 data. Expected weakness, written before the test: trades against the
  higher trend toward a zone often fail before reaching it (SMC-L2L-1 lost in train), and a trade needs a fresh zone on
  the far side, so it may be rare. Live LIQUIDITY HUNTER (SMC-HTF-1) is not changed by this test.

## Results (2026-12-28, run after the rules above were fixed) — **rejected by the trade-count rule**

Train 2017-01-19 → 2021-12-31, XAUUSD: no variant reached 30 trades.

| Variant | SCALP M5 (≥ 2R) | NORMAL M15 (≥ 3R) |
|---|---|---|
| bias none | 12 trades, WR 41.7%, PF 1.06, +0.4R | 0 trades |
| bias D1 | 4 trades, −4.0R | 0 trades |

For information only (they decide nothing):

| Variant | Validation 2022–2023 | Out-of-sample 2024 → 2026-10 | All years |
|---|---|---|---|
| SCALP none | 9 trades, PF 0.62, −2.7R | 115 trades, WR 19.1%, PF 0.53, **−45.4R**, DD 57.1R | 136 trades, PF 0.57, −47.7R |
| SCALP D1 | 4 trades, −4.0R | 42 trades, WR 23.8%, PF 0.71, −10.3R | 50 trades, PF 0.58, −18.4R |
| NORMAL none | 3 trades, +2.8R | 14 trades, PF 1.67, +5.5R | 17 trades, PF 1.88, +8.4R |
| NORMAL D1 | 0 trades | 4 trades, +9.9R | 4 trades, +9.9R |

SCALP none: 107 of 136 trades hit the stop before the magnet (18 reached it, 11 timed out); buys −12.9R, sells −34.8R;
the average target was 3.8R away. By year: 2019 +3.4 (2), 2020 −1.4 (7), 2021 −1.6 (3), 2022 −5.0 (5), 2023 +2.3 (4),
2024 +9.9 (19), 2025 −29.9 (50), 2026 −25.5 (46).

Reading: on M5, the move "in between" toward an untouched 4H zone is mostly not completed — price turns back before the
zone four times out of five. The M15 numbers are positive but on 17 trades in ten years (none in train), which is no
evidence. Live LIQUIDITY HUNTER stays SMC-HTF-1.
