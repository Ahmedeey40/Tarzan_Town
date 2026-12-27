-- Independent private BTC research trade lifecycle for Day Trade and Scalp.
-- No relationship to customer trading_signals; no order execution or public redistribution.
create table if not exists public.btc_research_trades (
  id uuid primary key default gen_random_uuid(),
  symbol text not null default 'BTCUSD' check (symbol = 'BTCUSD'),
  setup_type text not null check (setup_type in ('day_trade','scalp')),
  timeframe text not null check (timeframe in ('M5','M15')),
  direction text not null check (direction in ('buy','sell')),
  entry numeric not null check (entry > 0),
  sl numeric not null check (sl > 0),
  tp numeric not null check (tp > 0),
  rr numeric not null check (rr > 0),
  risk numeric not null check (risk > 0),
  signal_candle timestamptz not null,
  opened_at timestamptz not null,
  last_checked_at timestamptz not null,
  status text not null default 'OPEN' check (status in ('OPEN','TP_HIT','SL_HIT','INVALIDATED')),
  exit_price numeric,
  closed_at timestamptz,
  result_r numeric,
  source text not null default 'coinbase_exchange' check (source = 'coinbase_exchange'),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists btc_research_one_open_trade_per_setup
  on public.btc_research_trades(setup_type) where status = 'OPEN';
create index if not exists btc_research_trades_history_idx
  on public.btc_research_trades(created_at desc);
alter table public.btc_research_trades enable row level security;
revoke all on table public.btc_research_trades from anon, authenticated;
grant all on table public.btc_research_trades to service_role;
