-- Machine warning Telegram delivery ledger. Service-role Edge Functions only.
create table if not exists public.machine_alert_events (
  event_key text primary key check (char_length(event_key) between 1 and 240),
  state_key text not null check (char_length(state_key) between 1 and 160),
  message text not null check (char_length(message) between 5 and 3500),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  sent_count integer not null default 0 check (sent_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.machine_alert_events enable row level security;
revoke all on table public.machine_alert_events from anon, authenticated;
grant all on table public.machine_alert_events to service_role;
