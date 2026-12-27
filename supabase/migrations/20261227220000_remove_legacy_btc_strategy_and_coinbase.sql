-- Retire the legacy EMA20 crypto-trend backtest strategy and enforce BiQuote-only BTCUSD.
begin;

-- BTCUSD is the only enabled crypto instrument; all crypto venue metadata is normalized to BiQuote.
update public.market_instruments
set venue = 'biquote',
    enabled = (symbol = 'BTCUSD'),
    priority = case when symbol = 'BTCUSD' then 1 else 100 end,
    updated_at = now()
where asset_class = 'crypto';

alter table public.market_instruments
  drop constraint if exists market_instruments_venue_check;
alter table public.market_instruments
  add constraint market_instruments_venue_check check (venue = 'biquote');

-- Keep the parameter record used by the new BTC scanner, but remove it from the generic
-- strategy/backtest registry. The old crypto_trend strategy is no longer selectable.
update public.strategies
set key = 'btc_setup',
    name = 'BTC Setup Parameters',
    family = 'crypto',
    enabled = false,
    implemented = false,
    sort = 90,
    updated_at = now()
where key = 'crypto_trend';

-- Replace legacy EMA-pullback parameters with the new setup's actual controls.
update public.strategy_versions
set params = '{"retest_tolerance_atr":0.25,"min_stop_atr":0.35,"max_stop_atr":2.5,"stop_buffer_atr":0.12}'::jsonb,
    notes = 'BTCUSD BiQuote breakout-retest and liquidity-sweep scanner parameters; not a generic backtest strategy.'
where strategy_id = (select id from public.strategies where key = 'btc_setup');

-- Prevent queued jobs from running against the removed strategy. Completed jobs remain as audit history.
update public.backtest_jobs
set status = 'cancelled',
    heartbeat_at = now(),
    finished_at = now(),
    error = 'Cancelled: legacy crypto_trend EMA20 strategy has been retired.'
where 'crypto_trend' = any(strategy_keys)
  and status in ('queued','running','paused');

commit;
