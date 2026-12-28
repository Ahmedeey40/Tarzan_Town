# Machine 1 — Trend Pullback (TP-1)

The only strategy of Machine 1 since 2026-12-28. Code: `supabase/functions/machine/engine/strategies/trend_pullback.ts`,
live streams: `supabase/functions/machine/lib/trend_scanner.ts`.

## Classifications

| Classification | Symbol | Entry | Setup | Context | Target |
|---|---|---|---|---|---|
| SCALP | XAUUSD | M30 | H4 | D1 | 2R |
| NORMAL | XAUUSD | H1 | H4 | D1 | 3R |
| NORMAL | BTCUSD | H1 | H4 | D1 | 4R |

BTCUSD SCALP is not offered: no tested variant had an edge (M30 2R: 3 of 20 parameter sets positive).
D1 candles are built from H1 in UTC days, the same way in live scanning and in the backtests.

## Rules (buy; sell is the mirror)

1. **Market condition** — context (D1) and setup (H4) both in an up trend: close above EMA50 and EMA20 above EMA50.
2. **Pullback** — within the last 10 entry candles price touched the entry EMA20, and no candle closed below the entry EMA50.
3. **Confirmation** — the candle closes above the highest high of the previous 3 candles and above the EMA20; the
   previous candle had not already broken out (only the first break counts, no duplicates).
4. **Stop / invalidation** — below the pullback's lowest low (last 10 candles and the signal candle) minus 0.1 × ATR.
5. **Entry** — at the close of the signal candle (market; the next candle opens there). The signal is sent at once.
6. **Target** — one fixed target, everything closes there (no partials, no break-even move).
7. **Shared checks** — stop 0.5–3 × ATR; spread + slippage ≤ 5% of risk; one open trade per classification; no setup in
   the last hour before the gold weekly close; high-impact USD news ±30 min blocks XAUUSD setups; time limit SCALP 24 h,
   NORMAL 120 h; XAUUSD trades close at the weekly close.

The EMAs define the trend and the pullback area; the entry, stop and target come from price structure (the break of the
last candles, the pullback extreme, a fixed multiple of that risk).

## Validation (local replays on real data, 2026-12-28)

XAUUSD 2017-01-19 → 2026-10-31, production `market_candles`; spread = candle spread (minimum $0.15) + $0.03 slippage.
BTCUSD 2021-03-01 → 2026-12-26, Bitstamp 1-minute trades aggregated; spread 0.04% of price + $5 slippage.

| Setup | Trades | Win rate | PF | Net | Max DD | Positive years | 2017–21 | 2022–26 |
|---|---|---|---|---|---|---|---|---|
| XAUUSD NORMAL H1 3R | 320 | 37.2% | 1.39 | +74.1R | 10.2R | 8 / 10 | +12.0R | +62.1R |
| XAUUSD SCALP M30 2R | 457 | 40.0% | 1.15 | +39.8R | 19.3R | 6 / 10 | +3.3R | +36.4R |
| BTCUSD NORMAL H1 4R | 223 | 26.5% | 1.17 | +27.7R | 21.1R | 5 / 6 | −3.1R (2021) | +30.8R |

Robustness: XAUUSD NORMAL — 20 of 20 look/break parameter sets positive (+29R to +93R); doubled costs still +52.8R.
XAUUSD SCALP — 20 of 20 positive (+16R to +77R). BTCUSD NORMAL — 15 of 20 positive. Every trade re-computed by an
independent script from the candles (rules at decision time with closed candles only, fill, stop-first exits, R):
0 mismatches. The production engine reproduces the research numbers exactly.

**Caveat:** these rules were found while looking at the whole period, so 2024–2026 is not an untouched out-of-sample
test. The live forward results are the real test; the admin page shows them next to the backtest.
