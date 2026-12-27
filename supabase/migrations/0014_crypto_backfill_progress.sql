-- Resumable per-symbol/per-timeframe progress for the private Crypto research backfill.
create table if not exists public.crypto_backfill_progress (
  symbol text not null references public.market_instruments(symbol) on delete cascade,
  tf text not null check (tf in ('M5','M15','H1','H4')),
  start_ms bigint not null,
  next_start_ms bigint not null,
  target_end_ms bigint not null,
  status text not null default 'pending' check (status in ('pending','running','complete','error')),
  candles_stored bigint not null default 0 check (candles_stored >= 0),
  last_error text,
  updated_at timestamptz not null default now(),
  primary key (symbol, tf),
  check (start_ms <= next_start_ms),
  check (next_start_ms <= target_end_ms)
);
create index if not exists crypto_backfill_progress_queue_idx
  on public.crypto_backfill_progress(status, updated_at);
alter table public.crypto_backfill_progress enable row level security;
