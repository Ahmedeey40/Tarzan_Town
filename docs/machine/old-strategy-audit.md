# Tarzan Town machine — audit of the old strategy implementation

Written 2026-12-28 before the rebuild. Lists every component of the old strategy layer, what replaces it, and what must stay.

## Old signal generators (to be removed from signal generation)

| Component | Where | What it does today |
|---|---|---|
| ICT, SMC, AMD, S/R, Price Action, Breakout, Technical (vote), BBR + FVG | `supabase/functions/machine/engine/strategies/*.ts` | XAUUSD setups on M5 (live) and any timeframe (backtests), solo streams per strategy |
| Consensus stream | `engine/consensus.ts`, `engine/backtest.ts` | 3-of-N agreement; produced 0 trades in 2017–2026 replays |
| Live XAUUSD scanner | `machine/index.ts` → `scanLiveSignal` | Runs the enabled strategies on M5 / H1 / H4 every minute, inserts `trading_signals` |
| BTC Setup (7/7 Day Trade + 7/7 Scalp) | `machine/lib/btc_engine.ts`, `btc_rules.ts`, `btc_backtest.ts`, `crypto_scanner.ts` | BTCUSD setups on M15 / M5 from BiQuote candles, own trade lifecycle in `btc_research_trades` |
| BBR + FVG tracker | SQL `public.track_signals()`, cron `signal-tracker` | One-target lifecycle for BBR + FVG signals |
| Strategy catalogue | tables `strategies` (11 rows), `strategy_versions` (18 rows) | Admin ON/OFF per strategy, parameters per version |
| Strategy rules text | `lib/machine/strategy-rules.ts`, `lib/i18n-machine.ts` | Rules shown on Admin backtest pages |
| Admin strategy pages | `app/admin/machine/strategies`, `controls`, `backtests`, `components/admin/machine-forms.tsx`, `app/actions/machine.ts` | Strategy switches, parameter forms, backtest forms with strategy/timeframe choices |

## Measured result of the old strategies (local replays on production data)

- XAUUSD 2017-01-19 → 2026-10-31, each strategy alone, targets 1.5R / 2R (M5, M15) and 3R / 4R (H1), cost rule 5%: profit factor 0.5–1.06 for almost every strategy; the few positive ones made their profit in 2024–2026 only.
- Live configuration without the cost rule: −1,340R over 7,623 trades. With the cost rule: +120R (M5), all of it from 2024–2026.
- BTCUSD 2021-03 → 2026-12: profit factor below 1 for most strategies on M15 / M30 / H1.

## Must stay (not part of the strategy layer)

- Historical records: `trading_signals`, `signal_updates`, `signal_analysis`, `private.signal_results`, `backtest_*`, `btc_research_trades`, `private.lab_trades`, `audit_logs`.
- Subscriptions, payments, plans, profiles, authentication, Telegram links and deliveries.
- Market data: `market_candles`, BiQuote / AlgoSpecial ingestion, news calendar. Raw BiQuote data is never exposed to members.
- Telegram bot, machine-status audience rules, session messages, shaki-admin review.
- `public.track_xau_signals()` (live since 2026-12-28): tracks every XAUUSD signal's TP / SL / break-even; reused by the new engine.
- Live execution stays disabled. No other crypto instruments are enabled.
