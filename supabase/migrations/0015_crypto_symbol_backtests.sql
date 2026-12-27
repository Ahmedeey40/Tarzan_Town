alter table public.backtest_jobs add column if not exists symbol text not null default 'XAUUSD';
alter table public.backtest_jobs drop constraint if exists backtest_jobs_symbol_check;
alter table public.backtest_jobs add constraint backtest_jobs_symbol_check check (symbol in ('XAUUSD','BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT'));

insert into public.strategies (key,name,family,description,enabled,implemented,current_version,sort)
values ('crypto_trend','Crypto Trend Pullback','crypto',
'{"en":"24/7 crypto trend pullback with EMA20/EMA50, RSI and MACD alignment across M5/M15, H1 and H4.","so":"Istaraatiijiyad crypto 24/7 ah oo adeegsata EMA20/EMA50, RSI iyo MACD ee M5/M15, H1 iyo H4.","ar":"استراتيجية اتجاه وارتداد للعملات الرقمية على مدار الساعة باستخدام EMA وRSI وMACD."}'::jsonb,
true,true,1,90)
on conflict (key) do update set name=excluded.name,family=excluded.family,description=excluded.description,enabled=true,implemented=true;

insert into public.strategy_versions (strategy_id,version,params,notes)
select s.id,1,'{"pullback_lookback":4,"pullback_atr":0.25,"rsi_min":48,"rsi_max":68,"stop_buffer_atr":0.2,"min_stop_atr":0.5,"max_stop_atr":2.2,"target_r":2.5}'::jsonb,
'Crypto research backtest defaults; no spread, slippage or commission unless job-configured.'
from public.strategies s where s.key='crypto_trend'
and not exists (select 1 from public.strategy_versions v where v.strategy_id=s.id and v.version=1);