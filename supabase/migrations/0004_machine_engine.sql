-- =============================================================================
-- XAUUSD Trading Machine, phase 2: the engine runs as the Supabase Edge Function
-- "machine", started every minute by pg_cron. It stores market candles, runs
-- backtest jobs in short segments and writes heartbeats and logs.
-- =============================================================================

-- Candles (UTC open time; prices as the source gives them, bid for AlgoSpecial).
create table public.market_candles (
  symbol text not null,
  tf     text not null check (tf in ('M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1')),
  t      timestamptz not null,
  o double precision not null,
  h double precision not null,
  l double precision not null,
  c double precision not null,
  v double precision not null default 0,
  sp real not null default 0,
  source text not null,
  primary key (symbol, tf, t)
);
alter table public.market_candles enable row level security;
create policy market_candles_admin on public.market_candles for select to authenticated using (public.is_admin());

-- Which date ranges were already downloaded (so a range is fetched once).
create table public.market_chunks (
  symbol     text not null,
  tf         text not null,
  source     text not null,
  day_from   date not null,
  day_to     date not null,
  rows       integer not null default 0,
  fetched_at timestamptz not null default now(),
  primary key (symbol, tf, source, day_from)
);
alter table public.market_chunks enable row level security;
create policy market_chunks_admin on public.market_chunks for select to authenticated using (public.is_admin());

-- Backtest progress kept between short runs.
alter table public.backtest_jobs add column if not exists state jsonb not null default '{}'::jsonb;
alter table public.backtest_jobs add column if not exists engine_version text;
alter table public.backtest_jobs add column if not exists heartbeat_at timestamptz;

-- Trades: the stream (one strategy alone, or "consensus"), who agreed, and closing at a time limit.
alter table public.backtest_trades add column if not exists agree text[] not null default '{}';
alter table public.backtest_trades drop constraint if exists backtest_trades_outcome_check;
alter table public.backtest_trades add constraint backtest_trades_outcome_check
  check (outcome in ('tp1', 'tp2', 'tp3', 'sl', 'breakeven', 'open', 'invalidated', 'time'));

-- One worker at a time per task.
create table public.worker_locks (
  name  text primary key,
  until timestamptz not null
);
alter table public.worker_locks enable row level security;

create or replace function public.machine_lock(p_name text, p_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.worker_locks (name, until) values (p_name, now() + make_interval(secs => p_seconds))
  on conflict (name) do update set until = excluded.until where public.worker_locks.until < now();
  return found;
end;
$$;

create or replace function public.machine_unlock(p_name text)
returns void
language sql
security definer
set search_path = public
as $$ delete from public.worker_locks where name = p_name; $$;

-- The cron job proves itself with a secret whose hash is here (the secret itself is in Vault).
create or replace function public.machine_cron_ok(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = public, private
as $$
  select p_secret is not null and exists (select 1 from private.secrets where key = 'machine_cron_sha256' and value = public.sha256_hex(p_secret));
$$;

-- Candles as compact arrays (one row, so no row limit applies).
create or replace function public.machine_candles(p_symbol text, p_tf text, p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    't', coalesce(jsonb_agg((extract(epoch from t) * 1000)::bigint order by t), '[]'::jsonb),
    'o', coalesce(jsonb_agg(o order by t), '[]'::jsonb),
    'h', coalesce(jsonb_agg(h order by t), '[]'::jsonb),
    'l', coalesce(jsonb_agg(l order by t), '[]'::jsonb),
    'c', coalesce(jsonb_agg(c order by t), '[]'::jsonb),
    'v', coalesce(jsonb_agg(v order by t), '[]'::jsonb),
    'sp', coalesce(jsonb_agg(sp order by t), '[]'::jsonb)
  )
  from public.market_candles
  where symbol = p_symbol and tf = p_tf and t >= p_from and t < p_to;
$$;

revoke all on function public.machine_lock(text, integer) from public, anon, authenticated;
revoke all on function public.machine_unlock(text) from public, anon, authenticated;
revoke all on function public.machine_cron_ok(text) from public, anon, authenticated;
revoke all on function public.machine_candles(text, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.machine_lock(text, integer) to service_role;
grant execute on function public.machine_unlock(text) to service_role;
grant execute on function public.machine_cron_ok(text) to service_role;
grant execute on function public.machine_candles(text, text, timestamptz, timestamptz) to service_role;

-- Trade management (TP, partial exits, break-even, costs): edited in Admin → Controls.
insert into public.machine_settings (key, value) values
  ('trade', '{"tp1_r": 1, "tp_mode": "liquidity", "tp2_r": 2, "tp3_r": 3, "tp_min_r": 0.3, "tp1_close_pct": 33, "tp2_close_pct": 33, "breakeven": "tp1", "breakeven_lock_r": 0, "max_hold_intraday_hours": 24, "max_hold_swing_hours": 120, "min_spread": 0.15, "slippage": 0.03, "commission": 0}')
on conflict (key) do nothing;

-- Data sources (no keys needed for these).
insert into public.market_data_sources (name, kind, base_url, enabled, priority, limits)
select * from (values
  ('AlgoSpecial (XAUUSD history)', 'historical', 'https://www.algospecial.com/api/ohlc.php', true, 1,
   'Free, no key. 60 requests a minute and 1,000 a day per server address; 2,000 candles and 31 days per request. UTC times, broker bid prices, history from 2017-01-19 to 2026-10-30. Free for backtesting and commercial apps, not for resale as a data service. Attribution: AlgoSpecial.'),
  ('biquote.io (live XAUUSD, MT5)', 'live', 'https://biquote.io/api/XAUUSD/ohlc', true, 1,
   'Free, no key, commercial use allowed (no resale of the raw feed). MetaTrader 5 prices, same feed type as the history. Rolling windows only: M1 300, M5 288, M15/M30 192, H1 168, H4 180, D1 500 candles; the engine stores every closed candle so the history grows.'),
  ('xaus.com (gold reference price)', 'live', 'https://xaus.com/api/v1/spot', false, 2,
   'Free, no key, commercial use allowed with a link to xaus.com. Its chart candles differ from spot by 10-15 USD (futures-style), so the engine does not use them for candles.'),
  ('Forex Factory calendar (this week)', 'news', 'https://nfs.faireconomy.media/ff_calendar_thisweek.json', false, 1,
   'Free weekly calendar (impact, forecast, previous). No history: backtests can only use events saved here.')
) as v(name, kind, base_url, enabled, priority, limits)
where not exists (select 1 from public.market_data_sources);

-- Strategies built in engine version 1 (SMT stays unbuilt: it needs DXY history).
update public.strategies set implemented = true where key in ('ict', 'smc', 'amd', 'sr', 'price_action', 'technical', 'news');

with defaults(key, params, notes) as (values
  ('ict', '{"killzones": true, "london_kz": "02:00-05:00", "ny_kz": "07:00-10:00", "disp_atr": 1.0, "disp_body_ratio": 0.6, "sl_buffer_atr": 0.1, "expiry_bars": 12, "max_leg_bars": 40, "premium_discount": false}'::jsonb, 'Engine v1: sweep, structure shift with displacement, entry at the middle of the fair value gap, in a kill zone (New York time), with the context trend.'),
  ('smc', '{"zone_age_bars": 30, "touch_bars": 12, "sl_buffer_atr": 0.1, "premium_discount": true}'::jsonb, 'Engine v1: context and setup trends agree, setup BOS order block, price returns into it, entry-timeframe confirmation.'),
  ('amd', '{"min_range_atr": 1.5, "max_range_atr": 12, "sl_buffer_atr": 0.1, "sessions": "london,newyork"}'::jsonb, 'Engine v1: one side of the Asian range is run, price closes back inside, entry toward the other side.'),
  ('sr', '{"touches": 2, "tol_atr": 0.3, "lookback_swings": 40, "sl_buffer_atr": 0.15}'::jsonb, 'Engine v1: levels from clustered setup-timeframe swings, rejection candle at the level.'),
  ('price_action', '{"pullback_bars": 10, "sl_buffer_atr": 0.1}'::jsonb, 'Engine v1: setup EMA 50 trend, rejection pattern at a pullback extreme.'),
  ('technical', '{"rsi_low": 45, "rsi_high": 70}'::jsonb, 'Engine v1: votes only (EMA 20/50, RSI, MACD). Never trades alone.'),
  ('news', '{}'::jsonb, 'Engine v1: filter only. Blocks new signals inside the news window (Admin → News); no news trades yet.')
)
insert into public.strategy_versions (strategy_id, version, params, notes)
select s.id, s.current_version + 1, d.params, d.notes from public.strategies s join defaults d on d.key = s.key;

update public.strategies s set current_version = v.version
from (select strategy_id, max(version) as version from public.strategy_versions group by strategy_id) v
where v.strategy_id = s.id and s.key in ('ict', 'smc', 'amd', 'sr', 'price_action', 'technical', 'news');
