# Machine 2 — SMC-HTF-1 (top-down HTF zones, liquidity sweep, lower-timeframe CHoCH)

Status: **research**. Rules fixed on 2026-12-28 before any test, from the admin's class video (MT Trading Academy live
session of 27 Dec 2026, XAUUSD top-down Monthly → Weekly → Daily → 4H): zones marked on 4H/2H/Daily (`OB/4H`,
`BBR/4H`, `bbr/fvg/2H`, `br`), liquidity pools marked `$$$` (equal highs/lows, old swings), scenario paths "price runs into
the zone, takes the liquidity, rejects and goes to the next marked level" and "breaks the level, retests it, continues",
and the outlook slides ("watch the reaction, not just the level", "a revisit needs fresh confirmation", "plan first,
execute last").

Difference from SMC-MTF-1: the point of interest is a **4H** zone used on its **first visit**, the reversal must
**sweep liquidity** (an H1 swing) inside that zone, and the trade needs **room** to the next 4H liquidity.

## Streams

| Stream | Confirmation and entry candle | Target |
|---|---|---|
| SCALP | M5 | 2R |
| NORMAL | M15 | 3R |

## Rules (buy; sell is the mirror). Closed candles only, no look-ahead

Structure = the engine's (fractal swings 2/2, known after the 2nd right candle; close beyond the last swing = break;
against the trend = CHoCH).

1. **4H zones** (demand for buys), each created when its 4H candle closes:
   - `OB/4H`: for every 4H break up, the last bearish 4H candle at or up to 5 candles before the leg low (high–low);
   - `FVG/4H`: every bullish 4H fair value gap (≥ 0.1 ATR);
   - `BBR/4H`: for every 4H break up, the last bullish 4H candle at or up to 5 candles before the broken swing high
     (the breaker, retested after the break) (high–low).
   A zone is usable for 60 4H candles (about 10 trading days) while (a) no 4H candle has closed below its bottom and (b)
   it is **fresh**: no closed 4H candle touched it (low ≤ top) except the last two, i.e. this is the first visit.
2. **Liquidity sweep in the zone.** The entry timeframe (M5 SCALP / M15 NORMAL) prints a **CHoCH up** on this candle's
   close. Its leg low:
   - lies in the zone: at or below the zone top and not more than 0.25 × 4H ATR(14) below its bottom, with no entry-candle
     close below the bottom from the leg low to now;
   - is below the last H1 swing low known before the leg low (sell-side liquidity `$$$` taken);
   - is at most 16 entry candles old.
3. **One entry per zone:** only the first such CHoCH after the zone was touched.
4. **Room to the target:** the nearest known 4H swing high above the entry (buy-side liquidity, among the last 20) is at
   least the target distance away, or there is none.
5. **Variant `D1`:** the D1 structure trend (D1 built from H1, UTC days) must point the trade way; variant `none`: no
   higher bias (reaction trades at the zone).
6. **Order.** Market entry at the CHoCH candle's close. Stop = leg low − 0.1 × ATR(14) of the entry timeframe. One target:
   SCALP 2R, NORMAL 3R; no partials, no break-even; max hold 24 hours; closed before the weekend.

## Engineering constants (same as SMC-MTF-1, not tuned)

Stop 0.5–6 ATR (SCALP) / 0.5–4 ATR (NORMAL) of the entry candle; entry cost ≤ 5% of risk; one open trade per stream; no
daily cap; direction rule off. Costs: XAUUSD candle spread ≥ $0.15 + $0.03 slippage; BTCUSD 0.04% + $5.

## Protocol

- 2 variants per stream (`none`, `D1`). Train 2017-01-19 → 2021-12-31 selects the variant with the highest net R among
  those with ≥ 30 trades; if none is positive the stream is rejected without looking further.
- Selected variant once on validation 2022–2023 and out-of-sample 2024-01 → 2026-10-31. Acceptance in both: net R > 0,
  profit factor ≥ 1.10, max drawdown ≤ 25R, ≥ 30 trades. BTCUSD runs it unchanged and must pass the same rule for its
  own streams.
- This is Machine 2's 12th model on the same 2017–2026 data, so a pass is weaker evidence than a first try: even a pass
  goes to an admin-only forward test before any customer signal.

## Results (2026-12-28) — **rejected by the trade-count rule**

Train 2017-01-19 → 2021-12-31, XAUUSD: no variant reached 30 trades, so no variant could be selected.

| Variant | SCALP M5 2R | NORMAL M15 3R |
|---|---|---|
| bias none | 11 trades, PF 1.94, +4.6R | 5 trades, PF 4.37, +4.1R |
| bias D1 | 7 trades, PF 1.03, +0.1R | 4 trades, PF 2.91, +2.3R |

Most setups were refused because the entry cost was above 5% of a small M5/M15 stop (SCALP 403 of 540), above all in
the quiet 2017–2019 years. For information only (the decision above stands, these numbers decide nothing):

| Variant | Validation 2022–2023 | Out-of-sample 2024 → 2026-10 | All years |
|---|---|---|---|
| SCALP none | 12 trades, PF 0.98, −0.2R | 109 trades, WR 39.4%, PF 1.26, +16.9R, DD 9.2R | 132 trades, PF 1.27, +21.3R |
| SCALP D1 | 6 trades, +2.8R | 64 trades, PF 1.07, +2.7R | 77 trades, +5.6R |
| NORMAL none | 7 trades, −7.0R | 19 trades, PF 0.92, −1.2R | 31 trades, −4.1R |
| NORMAL D1 | 3 trades, −3.0R | 15 trades, PF 0.58, −5.1R | 22 trades, −5.8R |

SCALP none by year: 2019 −0.3 (1), 2020 +0.4 (5), 2021 +4.5 (5), 2022 +0.9 (8), 2023 −1.1 (4), 2024 −0.2 (19),
2025 +14.1 (39), 2026 +3.0 (51). BTCUSD, bias none unchanged: SCALP 39 trades −10.9R, NORMAL 18 trades −11.8R.

Independent audit (`research/audit_htf.py`): all 163 XAUUSD trades (bias none) re-checked on raw candles — CHoCH close
through the level, swept extreme inside the 4H zone, stop beyond it, swept extreme beyond an earlier confirmed H1
swing: 0 mismatches.

Reading: the only SMC model of the twelve with a positive gold out-of-sample at a modest drawdown, but on too few
trades before 2024 to be validated, and negative on BTCUSD. At most a candidate for an admin-only forward test.
