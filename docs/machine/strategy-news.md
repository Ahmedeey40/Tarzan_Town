# Machine 3 — News Trading Machine V1 (research stage NEWS-0)

Separate product (`news-machine`), machine key `news`, its own records (`news_assessments`) and heartbeat (`news_monitor`).
It never changes Machines 1 and 2. Admin-only until a version passes validation and the admin turns customer signals on.

## Data (free only)

| Need | Source | Note |
|---|---|---|
| Upcoming events, forecast, previous, actual | BiQuote calendar + Forex Factory weekly feed (already used by the machine) | Stored in `news_events` since Sep 2026 |
| Historical release times 2017–2026 | Official schedules (BLS: CPI, Employment Situation; BEA: PCE, GDP; Federal Reserve: FOMC) | Public; to be compiled into a dated event list |
| Historical consensus forecasts | Licensed data (not bought) | **Not available**: historical "actual vs forecast" surprise cannot be backtested |
| Price reaction | Own XAUUSD M5 2017–2026, BTCUSD Bitstamp M1 2021–2026, BiQuote live | |

## Event classification

- Tier 1 (market moving): CPI / Core CPI, Nonfarm Payrolls, Fed rate decision / FOMC statement / press conference,
  PCE / Core PCE.
- Tier 2 (important): Unemployment rate, Average hourly earnings, GDP, PPI, Retail sales, ISM, JOLTS, FOMC minutes, Initial jobless claims (the last two added 28 Dec 2026 at the admin's request: they appear in the London-open warning; no 10-minute notice, which stays tier 1).
- Tier 3 (minor): everything else (claims, housing, regional surveys, auctions). Not monitored for trades.

## Economic reading (documented, typical — never guaranteed)

A figure above the forecast is the stronger reading for inflation, employment and growth releases (USD-positive,
hawkish); for unemployment and jobless claims a higher figure is the weaker reading. A USD-positive surprise typically
pushes gold lower (higher yields and dollar) and weighs on BTC (tighter liquidity), and the reverse. Revisions of the
previous figure are read together with the new one. The machine records whether the actual price reaction followed the
typical direction, because it often does not (positioning, other news, the market's view of the Fed path).

## What NEWS-0 does now

1. **PRE-NEWS (about 10 minutes before a tier 1–2 USD release):** records the event, forecast, previous / revised value,
   what the consensus expects versus the previous figure, and the market state (price, typical M5 range, 4-hour change,
   spread). Decision: NO TRADE — the result is unknown and no pre-news rule is validated. Never claims the result.
2. **POST-NEWS (when the actual is out and 15 minutes of reaction have closed):** records actual vs forecast (surprise),
   the typical USD / gold / BTC reading, and the measured reaction after 5 and 15 minutes. Decision: NO TRADE until a
   post-news rule is validated. A record is never rewritten with later information.

## Research plan (no signal until it passes)

1. Compile official release times 2017–2026 for tier-1 events.
2. Pre-register a POST-NEWS reaction rule (e.g. continuation after a strong first 15-minute move, with a stop beyond the
   release extreme) before testing; train 2017–2021, validation 2022–2023, out-of-sample 2024–2026, by event type and
   symbol, with realistic spread at release times.
3. In parallel, the forward records (forecast, actual, reaction) build the evidence for a surprise-based rule.

## NEWS-1 — first POST-NEWS reaction rule (fixed 2026-12-28, before any test)

Events (official, free): `docs/machine/data/us_news_2017_2026.csv` — Nonfarm Payrolls and CPI (BLS release archives,
08:30 New York) and scheduled FOMC statements (Federal Reserve calendars, 14:00 New York); unscheduled Fed meetings and
notation votes are left out. 119 NFP, 117 CPI, 79 FOMC. No consensus forecasts (licensed), so the rule reads only the
price reaction, never the surprise.

Reaction candle R = the first 15 minutes after the release (the three M5 candles from T). ATR = ATR(14) of the M15
candles closed before T (built from M5). Nothing after a decision time is used.

- **Variant C (continuation):** R's body ≥ 1.5 × ATR and R closes in its outer 30% (buy: close ≥ low + 0.7 × range).
  Enter at R's close (T+15) in R's direction.
- **Variant B (break of the reaction range):** from T+15 to T+120 minutes, the first M5 close beyond R's high (buy) or
  R's low (sell). Enter at that close in that direction; only the first break counts.
- Both: stop at R's middle (low + 0.5 × range) minus 0.1 × ATR for buys (mirror for sells); one target 2R; time exit at
  the earlier of 6 hours after entry and 16:45 New York, at that M5 close. If one M5 candle touches both the stop and the
  target, the stop counts. One trade per event.
- Costs: XAUUSD $0.40 spread + $0.10 slippage on entry and $0.10 on the exit; BTCUSD 0.04% spread + $10 slippage on entry
  and $10 on the exit (wide news spreads).
- Protocol: train 2017-01-19 → 2021-12-31 selects the variant with the highest net R among those with ≥ 20 trades
  (pooled over the three events). Then validation 2022–2023 and out-of-sample 2024-01 → end of data, once. Acceptance
  in both: net R > 0, profit factor ≥ 1.10, max drawdown ≤ 25R, ≥ 20 trades. BTCUSD runs the selected variant unchanged
  (train 2021-03 → 2022, validation 2023, out-of-sample 2024–2026). Results by event type are reported, not selected on.

### NEWS-1 results (2026-12-28) — **rejected**

XAUUSD train 2017–2021: variant C 70 trades, PF 0.65, −17.8R (selected, highest net R); variant B 133 trades, PF 0.59,
−33.4R. Selected C, run once: validation 2022–2023 33 trades, PF 0.54, −10.8R; out-of-sample 2024 → 2026-10 41 trades,
PF 0.80, −5.5R. By event over all years: NFP 56 trades −10.4R, CPI 54 trades −20.7R, FOMC 34 trades −2.9R.
BTCUSD, C unchanged: train 29 trades −11.9R, validation 9 trades +3.7R, out-of-sample 29 trades PF 1.15 +2.6R
(too few trades and a negative train). 18 XAUUSD events had no data (before the data starts, Good Friday releases with
closed markets, after the data ends). Machine 3 stays at NEWS-0: monitoring and records only, no trade signal.

## NEWS-2 — PRE-NEWS trade at T−10 (fixed 2026-12-28, before any test)

Admin's request: about 10 minutes before a release (e.g. 15:20–15:25 for a 15:30 release) the machine sends Entry, SL
and a fixed TP; the market "prepares its direction" before the news; some releases can go both ways.

Same events and data as NEWS-1 (NFP, CPI 08:30 New York; FOMC 14:00 New York; XAUUSD M5 2017–2026). Decision at the
close of the M5 candle that ends at T−10 (nothing later is used). ATR = ATR(14) of H1 candles closed by then (from M5).
Drift = close at T−10 − open 4 hours before T.

- **Variant C (prepared direction):** |drift| ≥ 0.5 × ATR; market entry at T−10 in the drift's direction.
- **Variant F (fade the preparation):** same condition, entry against the drift.
- **Variant S (both ways):** at T−10, a buy stop 0.1 × ATR above the high of the last 30 minutes and a sell stop 0.1 × ATR
  below their low (one cancels the other); valid until T+30 minutes; filled at the stop price + $0.30 extra slippage.
- All: stop 1.0 × ATR from the entry (fixed, limited); one target 2R; time exit at T+2 hours at the M5 close; if one M5
  candle touches both stop and target, the stop counts. Costs: $0.30 spread + $0.10 slippage on entry, $0.30 slippage
  on the exit (news). One trade per event.
- Protocol: train 2017-01-19 → 2021-12-31 selects the variant with the highest net R among those with ≥ 20 trades;
  then validation 2022–2023 and out-of-sample 2024 → end of data once. Acceptance in both: net R > 0, PF ≥ 1.10,
  max drawdown ≤ 25R, ≥ 20 trades. XAUUSD only.

### NEWS-2 results (2026-12-28) — **rejected**

XAUUSD train 2017–2021: C 90 trades, PF 0.67, −24.1R (selected, highest net R); F 90 trades, PF 0.65, −25.7R; S 143
trades, PF 0.44, −75.2R. Selected C once: validation 2022–2023 40 trades, PF 1.14, +3.8R; out-of-sample 2024 → 2026-10
52 trades, PF 0.80, −9.4R. All years: 182 trades, −29.7R (NFP −1.7R, CPI −18.6R, FOMC −9.4R). A trade placed 10 minutes
before the release loses over time: the release decides the move, not the preparation before it. Machine 3 therefore
sends PRE-NEWS notices (event, time, the event's history, the market's drift, "no validated trade") and a London-open
news warning; a T−10 trade (Entry/SL/TP) goes to admins only as research, and to customers only if the admin turns the
customer-trades switch on.
