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

## Results

(Filled in after the test.)
