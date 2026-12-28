# Machine 2 — SMC-MTF-1 (the admin's multi-timeframe SMC model)

Status: **research**. Rules fixed on 2026-12-28 before any test, from the admin's own description, his chart screenshots
(XAUUSD 4H/1H/30M/15M/5M setups, "double entry" wicks, sweep-then-reverse drawings) and his three videos (zones drawn as
boxes with a dashed middle line: BB/D, BB/2H, FVG/4H, FVG/D, OB; zigzag: sweep → break of the last high → retest of
the box → continuation; 4H plan "wait for the reaction / break and retest, then confirmation").

Admin's words (Somali, 28 Dec 2026): first the direction, Buy or Sell, from 4H or 1H; on 30M look for the change of
character; on 15M the retest of an OB or FVG (IFVG if found); engulfing, sweep or rejection; the direction must be
followed first; BBR (breaker block retest); Fibonacci 0 / 0.5 / 1 retest; wait for the close; entry on 5M or 15M.

## Streams

| Stream | Entry candle | Target |
|---|---|---|
| SCALP | M5 | 2R |
| NORMAL | M15 | 3R |

Selection on XAUUSD. BTCUSD runs the selected variant unchanged.

## Rules (buy; sell is the mirror). Closed candles only, no look-ahead

Structure everywhere = the engine's structure: fractal swings (2 candles each side, known only after the 2nd right
candle closes); a close beyond the last known swing is a break; a break against the current trend is a CHoCH.

1. **Direction first.** Bias = structure trend on **H4** (variant `H4`) or on **H1** (variant `H1`). No bias → no trade.
2. **M30 change of character.** The newest M30 structure event of the last 16 M30 candles (8 hours) is a **CHoCH in the
   bias direction**. Its leg runs from the leg low (lowest low between the broken swing high and the break) upward.
3. **Points of interest (POI), computed once when the CHoCH closes.** Each is a box with 0 (top), 0.5 (middle), 1 (bottom):
   - **OB**: the last bearish M15 candle at, or up to 5 candles before, the M15 candle holding the leg low (high–low).
   - **FVG**: every bullish M15 fair value gap completed inside the leg, up to the CHoCH close.
   - **IFVG**: every bearish M15 fair value gap completed from 24 M15 candles before the leg low up to the CHoCH that an
     M15 close above its top has already inverted (now support).
   - **BBR** (breaker block): the last bullish M30 candle at, or up to 5 candles before, the broken M30 swing high
     (high–low).
   - A POI counts only if it lies wholly below the CHoCH close (price must come back down to retest it).
4. **Retest, confirmation and close (on the entry candle: M5 SCALP, M15 NORMAL), after the CHoCH M30 candle closed:**
   - the candle's low reaches a POI's top (0) and the candle **closes above that POI's middle (0.5)**;
   - confirmation on the same candle, one of: **bullish engulfing**, **rejection** (pin bar: lower wick ≥ 60% of the
     range and ≥ 2 bodies, close in the top 40%), or **sweep** (low below the lowest low of the previous 5 entry
     candles, close back above it and above the open);
   - variant `D` (discount) on: the POI's top must be at or below the leg's 0.5 Fibonacci level (leg low + half of the
     leg's highest high so far); off: any POI.
5. **One entry per CHoCH, while valid.** Only the first candle that meets step 4 can trade. The CHoCH is spent when an
   entry candle closes below the leg low, when 16 M30 candles have passed, or when a newer M30 structure event appears.
6. **Order.** Market entry at the signal candle's close. Stop = the lower of the candle's low and the bottom of the
   retested POI(s), minus 0.1 × M15 ATR(14). One target: SCALP 2R, NORMAL 3R. No partials, no break-even move. Max hold
   24 hours; closed before the weekend like every stream.

## Engineering constants (not tuned)

- Stop between 0.5 and 6 ATR(14) of the entry candle for SCALP (POIs are M15/M30 boxes, about 2–3 M5 ATRs), between
  0.5 and 4 for NORMAL.
- Entry cost (spread + slippage) at most 5% of the risk (`max_cost_r` 0.05), as in Machine 1.
- One open trade per stream, no daily cap, direction rule off, late entry 0.5 ATR.
- Costs: XAUUSD each candle's spread, at least $0.15, plus $0.03 slippage. BTCUSD 0.04% of price plus $5.

## Protocol

- Variants: bias `H4` / `H1` × discount `D` on / off = 4 per stream.
- Train 2017-01-19 → 2021-12-31: the variant with the highest net R among those with ≥ 30 train trades is selected per
  stream. If none is positive, the stream is rejected without looking further.
- The selected variant is then run once on validation (2022–2023) and out-of-sample (2024-01 → 2026-10-31).
- Acceptance (both segments): net R > 0, profit factor ≥ 1.10, max drawdown ≤ 25R, ≥ 30 trades.
- BTCUSD (2021-03 → 2026-12-26, train to 2022, validation 2023, OOS 2024–2026): same rule for its own streams.
- No rule above is changed after the results are seen. A failed model stays documented here.

## Results (2026-12-28) — **rejected**

Train 2017-01-19 → 2021-12-31, XAUUSD (W/L, profit factor, net R, max drawdown):

| Variant | SCALP M5 2R | NORMAL M15 3R |
|---|---|---|
| H4 bias, any POI | 57 trades, PF 1.24, **+7.8R** (selected), DD 8.9R | 69 trades, PF 1.10, +4.0R |
| H4 bias, discount | 25 trades, PF 0.72, −4.7R | 29 trades, PF 0.93, −1.3R |
| H1 bias, any POI | 69 trades, PF 1.11, +4.2R | 92 trades, PF 1.19, **+9.7R** (selected), DD 9.1R |
| H1 bias, discount | 32 trades, PF 0.64, −8.0R | 43 trades, PF 1.10, +2.4R |

Selected variants, run once:

| Stream | Validation 2022–2023 | Out-of-sample 2024 → 2026-10 | Verdict |
|---|---|---|---|
| SCALP (H4, any) | 68 trades, WR 45.6%, PF 1.44, +15.3R, DD 7.5R | 388 trades, WR 34.0%, PF 0.96, −9.9R, DD 36.1R | fails OOS |
| NORMAL (H1, any) | 105 trades, WR 29.5%, PF 0.73, −17.9R, DD 29.3R | 347 trades, WR 28.8%, PF 0.95, −12.7R, DD 40.4R | fails both |

By year, SCALP: 2017 −1.5, 2018 −1.1, 2019 −1.0, 2020 −3.3, 2021 +14.8, 2022 +12.4, 2023 +2.9, 2024 +15.3, 2025 +1.6,
2026 −26.8 (total 513 trades, +13.3R, PF 1.04). NORMAL: total 544 trades, −20.9R, PF 0.94.

BTCUSD, unchanged: SCALP 141 trades, −20.1R (PF 0.79); NORMAL 209 trades, −30.4R (PF 0.78); negative in train and OOS.

Most setups were refused because the entry cost was more than 5% of a small M5/M15 risk (SCALP 1,280 of 1,861).
Independent audit (`research/audit_mtf.py`): all 1,057 XAUUSD trades re-checked on raw candles — retest of the box
(low to 0, close beyond 0.5), engulfing/rejection/sweep on the entry candle, stop beyond candle and box, and an M30
close through the CHoCH level within 16 M30 candles: 0 mismatches (one flag was the level printed to 2 decimals).
