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
- Tier 2 (important): Unemployment rate, Average hourly earnings, GDP, PPI, Retail sales, ISM, JOLTS.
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
