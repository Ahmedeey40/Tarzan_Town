-- Research-only crypto setup candidates. These are deliberately separate from customer trading_signals.
create table if not exists public.crypto_signal_candidates (
  id uuid primary key default gen_random_uuid(),
  symbol text not null references public.market_instruments(symbol) on delete cascade,
  timeframe text not null check (timeframe in ('M5','M15')),
  strategy text not null default 'crypto_trend',
  direction text not null check (direction in ('buy','sell')),
  entry numeric not null check (entry > 0),
  sl numeric not null check (sl > 0),
  tp1 numeric not null check (tp1 > 0),
  tp2 numeric not null check (tp2 > 0),
  candle_open timestamptz not null,
  created_at timestamptz not null default now(),
  dedupe_key text not null unique,
  source text not null default 'binance_public',
  cost_model text not null default 'not_included',
  status text not null default 'research_only' check (status in ('research_only','expired','invalidated')),
  details jsonb not null default '{}'::jsonb
);
create index if not exists crypto_signal_candidates_symbol_time_idx
  on public.crypto_signal_candidates(symbol, timeframe, created_at desc);
alter table public.crypto_signal_candidates enable row level security;
-- No anon/authenticated policies: service-role Edge Function only.
