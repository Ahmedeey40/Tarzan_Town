# Strategy TSC-1 — Structure Continuation (version 1)

Written and fixed on 2026-12-28 **before any backtest of these rules**. Rules below are not changed after seeing results;
a change means a new version (TSC-2) with its own full test.

## Idea (research basis)

Professional price-action / market-structure practice (Dow structure, and its modern "smart money" refinement) trades
**continuation**: when the higher timeframes are in a clear structural trend, the best entries come after a counter-trend
pullback that breaks the lower timeframe's structure, reaches the discount (buys) / premium (sells) half of the higher
timeframe range, and then **changes character back** in the trend's direction with a strong candle. The stop sits beyond
the pullback's extreme (the point that proves the idea wrong), and the trade only exists if the opposite liquidity is far
enough away to pay the target.

Decisions use price structure only (swing highs / lows, breaks of structure, ranges, liquidity levels).
ATR is used only as a volatility yardstick (stop buffer, stop-size sanity, late-entry tolerance). No indicator gives a
direction.

## Timeframes

| Classification | Entry TF | Setup TF | Context TF | Target |
|---|---|---|---|---|
| NORMAL | H1 | H4 | D1 | 3R–4R (variant chosen on the training period only, see below) |
| SCALP | M15 or M30 (chosen on the training period only) | H1 / H4 | H4 / D1 | 2R |

Swings: 2 candles each side, a swing exists only from the candle that confirms it (no look-ahead).
Structure trend: direction of the last close beyond a confirmed swing (BOS / CHOCH).

## Rules (long; short is the mirror)

1. **Market condition.** Context TF structure trend is up AND setup TF structure trend is up. Otherwise NO TRADE.
2. **Pullback.** On the entry TF the structure had turned down (a bearish break) — the counter-trend leg.
3. **Location.** The lowest low of that leg is at or below the middle of the setup TF dealing range (last known setup swing
   high and low): the pullback reached discount. Otherwise NO TRADE.
4. **Confirmation.** The entry TF closes above its last confirmed swing high: a bullish CHOCH back in the trend direction.
   The breaking candle must be a strong candle: bullish, body at least 50% of its range.
5. **Late-entry rule.** The breaking candle's close may be at most 0.5 × risk beyond the broken level; at the next open the
   price may be at most 0.5 × ATR from that close (else the order is dropped, not chased).
6. **Stop.** Below the leg's lowest low, minus 0.1 × entry-TF ATR. Stop size must be 0.5–3 × ATR.
7. **Room.** Opposite liquidity = unbroken setup-TF and context-TF swing highs, previous day high, previous week high.
   NORMAL needs the nearest one at least 3R away; SCALP needs at least 2R. Otherwise NO TRADE (the target is never forced
   and the stop is never widened to improve R:R).
8. **Costs.** Spread + slippage must be at most 5% of the risk.
9. **Duplicates.** One open or pending position per symbol and classification; no new setup against an open position's
   direction; one setup per CHOCH candle.
10. **Invalidation.** Before the fill: the next open beyond the stop or too far (rule 5). After the fill: the stop. Time
    limit: SCALP 24 h, NORMAL 120 h; XAUUSD trades close before the weekly close.
11. **Entry.** Market order at the next candle's open (buys at ask + slippage, sells at bid − slippage).

## Variants decided on the training period only

Chosen once on the TRAIN segment, by highest profit factor with at least 40 trades (ties: more trades):

- Liquidity sweep: required or not. Required = the leg's low went below the previous day low or the latest setup-TF swing
  low (sell-side liquidity taken) while the setup-TF trend stayed up.
- NORMAL target: single 3R, or 50% at 2R (stop to entry) + 50% at 4R.
- SCALP entry timeframe: M15 (setup H1, context H4) or M30 (setup H4, context D1); target single 2R.

The variant is chosen on XAUUSD's training period and then applied **unchanged** to BTCUSD.

## Test plan (chronological, fixed in advance)

| Symbol | Train | Validation | Out-of-sample | Data |
|---|---|---|---|---|
| XAUUSD | 2017-01-19 → 2021-12-31 | 2022-01-01 → 2023-12-31 | 2024-01-01 → 2026-10-31 | production `market_candles` (AlgoSpecial history + BiQuote), bid prices, per-candle spread with $0.15 floor, $0.03 slippage |
| BTCUSD | 2021-03-01 → 2022-12-31 | 2023-01-01 → 2023-12-31 | 2024-01-01 → 2026-12-26 | Bitstamp 1-minute trades aggregated (BiQuote history too short), spread 0.04% of price, $5 slippage |

Stops are checked before targets inside a candle (conservative); on the fill candle only the stop counts.

**Acceptance (fixed in advance):** validation and out-of-sample both net R > 0 and profit factor ≥ 1.10, maximum drawdown
≤ 25R, at least 30 trades per segment for XAUUSD. A classification that fails is not activated.

## TSC-1 result and TSC-2 (2026-12-28)

TSC-1 failed the sample rule before any profit was looked at: XAUUSD NORMAL H1 produced 7 trades in 2017–2026 and SCALP
M30 55. A count-only funnel (no results) showed rule 7 removed 94% of NORMAL setups (348 → 21): it treated the setup
timeframe's last swing high and the previous day high as barriers, although in a continuation trade those are the levels
expected to break.

**TSC-2 changes rule 7 only:** opposite liquidity = unbroken **context timeframe** swings and the **previous week** high
(sells: low). Everything else, the variants, the test plan and the acceptance rule stay exactly as above.

## TSC-2 result and TSC-3 (2026-12-28, written before testing TSC-3)

TSC-2 failed on the training period (2017–2021): all 8 variants negative (profit factor 0.27–0.80). Validation and
out-of-sample were not used. Rejected.

**TSC-3 rules (buy; sell is the mirror). No variants — one fixed rule set:**

1. **Market condition (Dow structure).** On D1 and on H4 the last two confirmed swing highs are rising and the last two
   confirmed swing lows are rising, and the last close is above the last confirmed swing low.
2. **Pullback.** Within the last 10 entry candles there are at least 3 candles in a row each with a lower high than the
   one before (a counter-move), and the lowest low of those 10 candles stayed above the last confirmed H4 swing low.
3. **Confirmation.** The candle closes above the highest high of the previous 3 candles; the previous candle had not
   already done so (first break only).
4. **Stop.** Below the lowest low of the 10 candles and the signal candle, minus 0.1 × ATR (0.5–3 × ATR allowed).
5. **Room.** The nearest major opposite liquidity (unbroken D1/H4 context swings, previous week high) is at least the
   target away; otherwise NO TRADE.
6. **Targets.** SCALP: M30 entries (H4 setup, D1 context), single 2R. NORMAL: H1 entries (H4, D1), single 3R.
7. Costs ≤ 5% of risk, duplicates, invalidation, time limits and entry as in TSC-1.

Test plan and acceptance: unchanged (train → validation → out-of-sample, both latter PF ≥ 1.10 and net R > 0, DD ≤ 25R,
≥ 30 trades per segment). **Honest caveat:** TSC-3 borrows the shape of Machine 1's Trend Pullback, whose full-period
results were already seen, so its later segments are not a fully blind test.

## TSC-3 result (2026-12-28)

Training period 2017–2021, XAUUSD: SCALP M30 41 trades, profit factor 0.99, −0.1R; NORMAL H1 38 trades, profit factor
0.77, −5.9R. Both fail the training check, so TSC-3 is rejected; validation and out-of-sample were not used.
Machine 2 stays in research and sends no signals.
