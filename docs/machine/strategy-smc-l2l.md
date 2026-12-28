# Machine 2 — SMC-L2L-1 (liquidity to liquidity), XAUUSD only

Status: **research**. Rules fixed on 2026-12-28 before any test, from the admin's request ("liquidity to liquidity; keep
Day trade and Scalp apart; Day trade with a good target; SMT; Machine 2 XAUUSD only, no BTC") and his two videos:
XAUUSD M15 trades of 13 Jul 2026 (sweep of a high into a 1H/4H supply zone, M15 shift, stop above the sweep, target at
the dotted `$$$` sell-side liquidity: R:R 3.67, 3.92, 4.69 for the day trades and 1.49 for a quick one) and a 30M/1H
plan of 20 Jul 2026 (`OB/1H`, `$$$` above, `X` liquidity below, paths from one pool to the other).

**Machine 2 trades XAUUSD only from this version on.** BTCUSD is not tested or traded by Machine 2.

**SMT is not part of this version:** an SMT divergence needs a second, correlated market (DXY or XAGUSD) for the same
years; the database holds only XAUUSD and crypto, and no free 2017–2026 DXY/XAGUSD history is reachable here. It can be
added once such data is available (live recording first).

## Streams (kept apart)

| Stream | Confirmation and entry | Target | Max hold |
|---|---|---|---|
| SCALP | M5 CHoCH close | nearest opposing liquidity at least 1.5R away, capped at 4R | 24 h |
| DAY (NORMAL) | M15 CHoCH close | nearest opposing liquidity at least 3R away and at most 8R; none → no trade | 48 h |

## Rules (buy; sell is the mirror). Closed candles only, no look-ahead

1. **HTF zone.** Zones as in SMC-HTF-1 (OB, FVG, BBR) built on **H4** (variant `H4`) or on **H1 and H4** (variant
   `H1H4`); usable for 60 candles of their timeframe while no candle of that timeframe has closed below the bottom.
   (No first-visit rule.)
2. **Reversal from the zone.** The entry timeframe prints a CHoCH up on this close; its leg low is at most 16 entry
   candles old, came after the zone was created, lies at or below the zone top and not more than 0.25 × ATR(14) of the
   zone's timeframe below its bottom, and no entry candle has closed below the zone bottom since the leg low.
   One entry per zone: only the first CHoCH up whose leg low lies in the zone can trade.
3. **Liquidity taken (start pool).** The leg low is below a sell-side pool and the CHoCH close is back above it. Pools:
   the last 10 H1 swing lows known before the leg low, the previous day's low (same trading day), the previous week's
   low.
4. **Liquidity to reach (target pool).** Buy-side pools above the entry: the last 20 known H1 swing highs, the last 20
   known H4 swing highs, the previous day's high, the previous week's high, today's Asian high (once the session is
   over). Target as in the table: the first pool far enough; the target is the pool's price (SCALP: or 4R if nearer).
5. **Bias variant:** `none` (reaction at the zone) or `H4` (H4 structure trend must agree).
6. **Order.** Market entry at the CHoCH close; stop = leg low − 0.1 × ATR(14) of the entry timeframe; one target; no
   partials or break-even; closed before the weekend.

## Engineering constants (unchanged)

Stop 0.5–6 ATR (SCALP, M5) / 0.5–4 ATR (DAY, M15); entry cost ≤ 5% of risk; one open trade per stream; no daily cap.
XAUUSD costs: candle spread ≥ $0.15 + $0.03 slippage.

## Protocol

- 4 variants per stream (`H4`/`H1H4` × `none`/`H4`). Train 2017-01-19 → 2021-12-31 selects, per stream, the variant
  with the highest net R among those with ≥ 30 trades; none positive or none with 30 → stream rejected.
- Selected variant once on validation 2022–2023 and out-of-sample 2024-01 → 2026-10-31. Acceptance in both: net R > 0,
  profit factor ≥ 1.10, max drawdown ≤ 25R, ≥ 30 trades.
- Machine 2's 13th model on the same data: even a pass goes to an admin-only forward test first.

## Results (2026-12-28) — **rejected in train**

Train 2017-01-19 → 2021-12-31, XAUUSD:

| Variant | SCALP (M5, 1.5–4R) | DAY (M15, 3–8R) |
|---|---|---|
| H4 zones, no bias | 77 trades, WR 37.7%, PF 0.89, −4.5R | 96 trades, WR 25.0%, PF 0.59, −28.2R |
| H4 zones, H4 bias | 49 trades, WR 38.8%, PF 0.88, −3.2R | 64 trades, WR 25.0%, PF 0.59, −18.4R |
| H1+H4 zones, no bias | 150 trades, WR 36.7%, PF 0.80, −16.8R | 186 trades, WR 24.7%, PF 0.58, −55.7R |
| H1+H4 zones, H4 bias | 84 trades, WR 33.3%, PF 0.73, −13.7R | 96 trades, WR 21.9%, PF 0.44, −39.4R |

No variant positive, so both streams are rejected; validation and out-of-sample were not run (protocol).
The far liquidity targets of the day trades were reached too rarely (about one trade in four) to pay for the losses.
