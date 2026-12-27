-- Restrict the private crypto research/backtest path to Coinbase BTC-USD only.
-- Coinbase Exchange market data is used only for internal research/backtesting; no end-user delivery.
alter table public.market_instruments drop constraint if exists market_instruments_venue_check;
alter table public.market_instruments add constraint market_instruments_venue_check
  check (venue in ('binance_spot','coinbase_exchange'));

update public.market_instruments
set enabled = false, updated_at = now()
where asset_class = 'crypto' and symbol <> 'BTCUSD';

insert into public.market_instruments(symbol,asset_class,venue,enabled,priority)
values ('BTCUSD','crypto','coinbase_exchange',true,1)
on conflict (symbol) do update set
  asset_class = excluded.asset_class,
  venue = excluded.venue,
  enabled = true,
  priority = 1,
  updated_at = now();

-- Prevent previously queued/running tests for other crypto symbols from continuing.
update public.backtest_jobs
set status = 'cancelled', heartbeat_at = now(), finished_at = now(),
    error = 'Cancelled: crypto backtesting is restricted to BTCUSD only.'
where symbol in ('BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT')
  and status in ('queued','running','paused');

-- Retain historical completed jobs for audit; new job validation and worker allow only BTCUSD.
alter table public.backtest_jobs drop constraint if exists backtest_jobs_symbol_check;
alter table public.backtest_jobs add constraint backtest_jobs_symbol_check
  check (symbol in ('XAUUSD','BTCUSD','BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT'));
