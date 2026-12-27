-- BTC-specific visibility and independent strategy controls.
-- Public delivery is deliberately not enabled: Coinbase BTC-USD data remains private research only.
insert into public.machine_settings(key, value)
values ('btc', '{"visibility":"private","day_trade_enabled":true,"scalp_enabled":true}'::jsonb)
on conflict (key) do nothing;
