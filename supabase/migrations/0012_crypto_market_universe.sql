-- Database-managed crypto universe for free public market-data ingestion.
create table if not exists public.market_instruments (
  symbol text primary key check (symbol ~ '^[A-Z0-9]{5,24}$'),
  asset_class text not null check (asset_class in ('crypto')),
  venue text not null check (venue in ('binance_spot')),
  enabled boolean not null default true,
  priority integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists market_instruments_enabled_priority_idx
  on public.market_instruments (asset_class, enabled, priority);
alter table public.market_instruments enable row level security;
-- Engine accesses this table with the Supabase service role. No anon/user write policy is granted.
insert into public.market_instruments(symbol,asset_class,venue,enabled,priority)
values
  ('BTCUSDT','crypto','binance_spot',true,1),
  ('ETHUSDT','crypto','binance_spot',true,2),
  ('SOLUSDT','crypto','binance_spot',true,3),
  ('BNBUSDT','crypto','binance_spot',true,4)
on conflict(symbol) do update set asset_class=excluded.asset_class, venue=excluded.venue, enabled=excluded.enabled, priority=excluded.priority, updated_at=now();
