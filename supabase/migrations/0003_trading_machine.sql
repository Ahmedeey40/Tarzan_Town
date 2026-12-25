-- =============================================================================
-- XAUUSD Trading Machine, phase 1: product, plans, manual payments approved by
-- the admin, subscriptions, Telegram linking, machine settings and the tables
-- the Python engine will fill (signals, backtests, news, heartbeats, logs).
-- Nothing here creates market data, signals or results: those come only from
-- the engine. Every trading parameter is a row in machine_settings.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Products: a product can be the Trading Machine (special page with plans)
-- ---------------------------------------------------------------------------
alter table public.products add column if not exists kind text not null default 'standard'
  check (kind in ('standard', 'machine'));

-- ---------------------------------------------------------------------------
-- Audit log (written only by triggers and security definer functions)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid references public.profiles (id) on delete set null,
  action      text not null,
  target_type text not null,
  target_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_list on public.audit_logs (created_at desc);

create or replace function public.audit(p_action text, p_type text, p_id text, p_details jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (auth.uid(), p_action, p_type, p_id, coalesce(p_details, '{}'::jsonb));
$$;
revoke all on function public.audit(text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  row_data jsonb := to_jsonb(coalesce(new, old));
begin
  perform public.audit(
    lower(tg_op), tg_table_name,
    coalesce(row_data ->> 'id', row_data ->> 'key'),
    case when tg_op = 'UPDATE' then jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new))
         else jsonb_build_object('row', row_data) end
  );
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------------
-- Machine settings: one row per group, edited in Admin → Trading Machine
-- ---------------------------------------------------------------------------
create table public.machine_settings (
  key        text primary key check (key ~ '^[a-z_]{2,40}$'),
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create trigger machine_settings_touch before update on public.machine_settings for each row execute function public.touch_updated_at();
create trigger machine_settings_audit after insert or update or delete on public.machine_settings for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Plans and payment methods (prices, durations and numbers set by the admin)
-- ---------------------------------------------------------------------------
create table public.machine_plans (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null references public.products (id) on delete cascade,
  name          jsonb not null default '{}'::jsonb,
  description   jsonb not null default '{}'::jsonb,
  price         numeric(12, 2) not null check (price >= 0),
  currency      text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  duration_days integer not null check (duration_days between 1 and 3660),
  published     boolean not null default true,
  sort          integer not null default 0,
  created_at    timestamptz not null default now()
);
create trigger machine_plans_audit after insert or update or delete on public.machine_plans for each row execute function public.audit_row();

create table public.payment_methods (
  id             uuid primary key default gen_random_uuid(),
  name           jsonb not null default '{}'::jsonb,
  kind           text not null default 'manual' check (kind in ('manual', 'nowpayments')),
  instructions   jsonb not null default '{}'::jsonb,
  account_name   text check (account_name is null or char_length(account_name) <= 80),
  account_number text check (account_number is null or char_length(account_number) <= 60),
  published      boolean not null default true,
  sort           integer not null default 0,
  created_at     timestamptz not null default now()
);
create trigger payment_methods_audit after insert or update or delete on public.payment_methods for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Payments: the user sends money, then enters the transaction reference.
-- Only the admin can verify it; that is what activates a subscription.
-- ---------------------------------------------------------------------------
create table public.payments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  plan_id     uuid not null references public.machine_plans (id) on delete restrict,
  method_id   uuid not null references public.payment_methods (id) on delete restrict,
  amount      numeric(12, 2) not null,
  currency    text not null,
  reference   text not null check (char_length(trim(reference)) between 3 and 80),
  payer_phone text check (payer_phone is null or char_length(payer_phone) <= 30),
  status      text not null default 'submitted' check (status in ('submitted', 'verified', 'rejected', 'refunded')),
  admin_note  text check (admin_note is null or char_length(admin_note) <= 500),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  -- Online gateway (NOWPayments): filled only by the checked callback.
  gateway            text check (gateway is null or gateway in ('nowpayments')),
  gateway_invoice_id text unique,
  gateway_payment_id text,
  gateway_status     text,
  pay_currency       text,
  actually_paid      numeric(30, 10),
  gateway_updated_at timestamptz,
  created_at  timestamptz not null default now()
);
-- The same transaction cannot be used twice for one payment method.
create unique index payments_unique_reference on public.payments (method_id, lower(trim(reference)));
create index payments_list on public.payments (status, created_at desc);
create index payments_user on public.payments (user_id, created_at desc);

create or replace function public.prepare_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  plan record;
  waiting integer;
begin
  select p.price, p.currency, p.published into plan from public.machine_plans p where p.id = new.plan_id;
  if not found or not plan.published then raise exception 'This plan is not available.'; end if;
  if not exists (select 1 from public.payment_methods m where m.id = new.method_id and m.published) then
    raise exception 'This payment method is not available.';
  end if;
  -- The price always comes from the plan, never from the browser.
  new.amount := plan.price;
  new.currency := plan.currency;
  new.reference := trim(new.reference);
  new.status := 'submitted';
  new.admin_note := null;
  new.reviewed_by := null;
  new.reviewed_at := null;
  new.gateway := null;
  new.gateway_invoice_id := null;
  new.gateway_payment_id := null;
  new.gateway_status := null;
  new.pay_currency := null;
  new.actually_paid := null;
  new.gateway_updated_at := null;
  select count(*) into waiting from public.payments where user_id = new.user_id and status = 'submitted';
  if waiting >= 3 then raise exception 'You already have 3 payments waiting for review.'; end if;
  return new;
end;
$$;
create trigger payments_prepare before insert on public.payments for each row execute function public.prepare_payment();

-- ---------------------------------------------------------------------------
-- Subscriptions (created only by the admin approving a payment)
-- An active subscription whose end date has passed is expired.
-- ---------------------------------------------------------------------------
create table public.subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  plan_id    uuid references public.machine_plans (id) on delete set null,
  payment_id uuid unique references public.payments (id) on delete set null,
  status     text not null default 'active' check (status in ('active', 'suspended', 'cancelled')),
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  note       text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index subscriptions_user on public.subscriptions (user_id, ends_at desc);
create trigger subscriptions_touch before update on public.subscriptions for each row execute function public.touch_updated_at();

-- Does the signed-in person have access right now?
create or replace function public.my_machine_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.subscriptions s
    where s.user_id = auth.uid() and s.status = 'active' and now() >= s.starts_at and now() < s.ends_at
  );
$$;

-- Activation itself (internal: called only after the admin, or a checked gateway callback, approved).
create or replace function public.activate_payment(p_payment uuid, p_note text, p_actor uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  pay record;
  days integer;
  start_at timestamptz;
  sub_id uuid;
begin
  select * into pay from public.payments where id = p_payment for update;
  if not found then raise exception 'Payment not found.'; end if;
  if pay.status <> 'submitted' then raise exception 'This payment was already reviewed.'; end if;
  select duration_days into days from public.machine_plans where id = pay.plan_id;
  -- A renewal starts when the current access ends, so no paid day is lost.
  select greatest(now(), coalesce(max(s.ends_at), now())) into start_at
    from public.subscriptions s where s.user_id = pay.user_id and s.status = 'active' and s.ends_at > now();
  insert into public.subscriptions (user_id, plan_id, payment_id, status, starts_at, ends_at, note)
    values (pay.user_id, pay.plan_id, pay.id, 'active', start_at, start_at + make_interval(days => days), left(p_note, 500))
    returning id into sub_id;
  update public.payments set status = 'verified', admin_note = left(p_note, 500), reviewed_by = p_actor, reviewed_at = now() where id = p_payment;
  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
    values (p_actor, 'verify_and_activate', 'payments', p_payment::text, jsonb_build_object('subscription', sub_id, 'days', days, 'note', p_note));
  return sub_id;
end;
$$;
revoke all on function public.activate_payment(uuid, text, uuid) from public, anon, authenticated;

-- Admin: verify (and activate) or reject a payment, in one transaction.
create or replace function public.admin_review_payment(p_payment uuid, p_approve boolean, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  current_status text;
begin
  if not public.is_admin() then raise exception 'Only an admin can review payments.'; end if;
  select status into current_status from public.payments where id = p_payment for update;
  if not found then raise exception 'Payment not found.'; end if;
  if current_status <> 'submitted' then raise exception 'This payment was already reviewed.'; end if;
  if p_approve then
    return public.activate_payment(p_payment, p_note, auth.uid());
  end if;
  update public.payments set status = 'rejected', admin_note = left(p_note, 500), reviewed_by = auth.uid(), reviewed_at = now() where id = p_payment;
  perform public.audit('reject', 'payments', p_payment::text, jsonb_build_object('note', p_note));
  return null;
end;
$$;

-- NOWPayments: the buyer's own payment gets its invoice id (once).
create or replace function public.attach_payment_invoice(p_payment uuid, p_invoice text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Please log in first.'; end if;
  if p_invoice is null or p_invoice !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'Bad invoice id.'; end if;
  update public.payments p set gateway = 'nowpayments', gateway_invoice_id = p_invoice, gateway_status = 'waiting', gateway_updated_at = now()
    where p.id = p_payment and p.user_id = auth.uid() and p.status = 'submitted' and p.gateway_invoice_id is null
      and exists (select 1 from public.payment_methods m where m.id = p.method_id and m.kind = 'nowpayments');
  if not found then raise exception 'Payment not found.'; end if;
end;
$$;

-- NOWPayments callback (the website has already checked the signature; the secret proves it is the website).
create or replace function public.gateway_payment_event(
  p_secret text, p_order uuid, p_invoice text, p_payment_id text, p_status text,
  p_price numeric, p_price_currency text, p_paid numeric, p_pay_currency text
)
returns text
language plpgsql
security definer
set search_path = public, private
as $$
declare
  pay record;
  auto boolean;
begin
  if p_secret is null or not exists (select 1 from private.secrets where key = 'nowpayments_ipn_sha256' and value = public.sha256_hex(p_secret)) then
    raise exception 'Not allowed.';
  end if;
  select * into pay from public.payments where id = p_order for update;
  if not found or pay.gateway is distinct from 'nowpayments' then return 'unknown'; end if;
  if p_invoice is not null and pay.gateway_invoice_id is distinct from p_invoice then return 'unknown'; end if;
  if p_status is null or p_status !~ '^[a-z_]{2,30}$' then return 'bad_status'; end if;
  -- The price must be exactly the plan price that was charged.
  if p_price is distinct from pay.amount or lower(p_price_currency) is distinct from lower(pay.currency) then
    insert into public.audit_logs (action, target_type, target_id, details)
      values ('gateway_amount_mismatch', 'payments', p_order::text, jsonb_build_object('price', p_price, 'currency', p_price_currency, 'expected', pay.amount, 'expected_currency', pay.currency));
    return 'mismatch';
  end if;
  update public.payments set gateway_payment_id = left(p_payment_id, 64), gateway_status = p_status, actually_paid = p_paid,
    pay_currency = left(p_pay_currency, 20), gateway_updated_at = now() where id = p_order;
  insert into public.audit_logs (action, target_type, target_id, details)
    values ('gateway_' || p_status, 'payments', p_order::text, jsonb_build_object('payment_id', p_payment_id, 'paid', p_paid, 'pay_currency', p_pay_currency));
  if p_status = 'finished' and pay.status = 'submitted' then
    select coalesce((value ->> 'auto_activate')::boolean, false) into auto from public.machine_settings where key = 'payments';
    if coalesce(auto, false) then
      perform public.activate_payment(p_order, 'NOWPayments: finished', null);
      return 'activated';
    end if;
  end if;
  return 'recorded';
end;
$$;
grant execute on function public.gateway_payment_event(text, uuid, text, text, text, numeric, text, numeric, text) to anon, authenticated;

create or replace function public.admin_set_payment_secret(p_hash text)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can connect payments.'; end if;
  if p_hash !~ '^[0-9a-f]{64}$' then raise exception 'Bad secret hash.'; end if;
  insert into private.secrets (key, value) values ('nowpayments_ipn_sha256', p_hash)
    on conflict (key) do update set value = excluded.value;
  perform public.audit('nowpayments_connect', 'private.secrets', 'nowpayments_ipn_sha256');
end;
$$;

-- Admin: suspend, resume, cancel or extend a subscription.
create or replace function public.admin_subscription_action(p_sub uuid, p_action text, p_days integer default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can change subscriptions.'; end if;
  if p_action = 'suspend' then
    update public.subscriptions set status = 'suspended', note = coalesce(left(p_note, 500), note) where id = p_sub and status = 'active';
  elsif p_action = 'resume' then
    update public.subscriptions set status = 'active', note = coalesce(left(p_note, 500), note) where id = p_sub and status = 'suspended';
  elsif p_action = 'cancel' then
    update public.subscriptions set status = 'cancelled', note = coalesce(left(p_note, 500), note) where id = p_sub and status <> 'cancelled';
  elsif p_action = 'extend' then
    if p_days is null or p_days < 1 or p_days > 3660 then raise exception 'Days must be between 1 and 3660.'; end if;
    update public.subscriptions set ends_at = greatest(ends_at, now()) + make_interval(days => p_days), note = coalesce(left(p_note, 500), note) where id = p_sub and status <> 'cancelled';
  else
    raise exception 'Unknown action.';
  end if;
  if not found then raise exception 'Nothing changed: check the subscription status.'; end if;
  perform public.audit(p_action, 'subscriptions', p_sub::text, jsonb_build_object('days', p_days, 'note', p_note));
end;
$$;

-- ---------------------------------------------------------------------------
-- Telegram: link an account with a one-time code (never by username)
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.secrets (
  key   text primary key,
  value text not null
);

create table public.telegram_links (
  user_id          uuid primary key references public.profiles (id) on delete cascade,
  telegram_user_id bigint not null unique,
  chat_id          bigint not null,
  username         text,
  linked_at        timestamptz not null default now()
);

create table public.telegram_link_tokens (
  token_hash text primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index telegram_link_tokens_user on public.telegram_link_tokens (user_id, created_at desc);

create or replace function public.sha256_hex(p_text text)
returns text
language sql
immutable
as $$ select encode(sha256(convert_to(p_text, 'UTF8')), 'hex') $$;

-- The signed-in person gets a code for t.me/<bot>?start=<code>, valid 15 minutes.
create or replace function public.create_telegram_link_token()
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  token text := replace(gen_random_uuid()::text, '-', '');
  recent integer;
begin
  if me is null then raise exception 'Please log in first.'; end if;
  select count(*) into recent from public.telegram_link_tokens where user_id = me and created_at > now() - interval '1 hour';
  if recent >= 10 then raise exception 'Too many codes. Please try again later.'; end if;
  delete from public.telegram_link_tokens where user_id = me and used_at is null;
  insert into public.telegram_link_tokens (token_hash, user_id, expires_at) values (public.sha256_hex(token), me, now() + interval '15 minutes');
  return token;
end;
$$;

create or replace function public.check_bot_secret(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = public, private
as $$
  select p_secret is not null and exists (
    select 1 from private.secrets where key = 'telegram_webhook_sha256' and value = public.sha256_hex(p_secret)
  );
$$;
revoke all on function public.check_bot_secret(text) from public, anon, authenticated;

-- Called by the bot's webhook (which proves itself with the webhook secret).
create or replace function public.telegram_link_account(p_secret text, p_token text, p_tg_user bigint, p_chat bigint, p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  t record;
  other uuid;
begin
  if not public.check_bot_secret(p_secret) then raise exception 'Not allowed.'; end if;
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return 'invalid'; end if;
  select * into t from public.telegram_link_tokens where token_hash = public.sha256_hex(p_token) for update;
  if not found then return 'invalid'; end if;
  if t.used_at is not null then return 'used'; end if;
  if t.expires_at < now() then return 'expired'; end if;
  select user_id into other from public.telegram_links where telegram_user_id = p_tg_user;
  if other is not null and other <> t.user_id then return 'taken'; end if;
  insert into public.telegram_links (user_id, telegram_user_id, chat_id, username, linked_at)
    values (t.user_id, p_tg_user, p_chat, left(p_username, 64), now())
    on conflict (user_id) do update set telegram_user_id = excluded.telegram_user_id, chat_id = excluded.chat_id, username = excluded.username, linked_at = now();
  update public.telegram_link_tokens set used_at = now() where token_hash = t.token_hash;
  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
    values (t.user_id, 'telegram_link', 'telegram_links', t.user_id::text, jsonb_build_object('telegram_user_id', p_tg_user));
  return 'linked';
end;
$$;
grant execute on function public.telegram_link_account(text, text, bigint, bigint, text) to anon, authenticated;

-- What the bot may tell a Telegram user about their own account (/status).
create or replace function public.telegram_account_status(p_secret text, p_tg_user bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  link record;
  ends timestamptz;
begin
  if not public.check_bot_secret(p_secret) then raise exception 'Not allowed.'; end if;
  select l.user_id, p.full_name into link from public.telegram_links l join public.profiles p on p.id = l.user_id where l.telegram_user_id = p_tg_user;
  if not found then return jsonb_build_object('linked', false); end if;
  select max(ends_at) into ends from public.subscriptions where user_id = link.user_id and status = 'active' and ends_at > now() and starts_at <= now();
  return jsonb_build_object('linked', true, 'name', link.full_name, 'active', ends is not null, 'ends_at', ends);
end;
$$;
grant execute on function public.telegram_account_status(text, bigint) to anon, authenticated;

create or replace function public.unlink_telegram()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Please log in first.'; end if;
  delete from public.telegram_links where user_id = auth.uid();
  perform public.audit('telegram_unlink', 'telegram_links', auth.uid()::text);
end;
$$;

-- Admin stores only the hash of the webhook secret (the secret stays in the bot's Supabase Edge Function secrets).
create or replace function public.admin_set_bot_secret(p_hash text)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can connect the bot.'; end if;
  if p_hash !~ '^[0-9a-f]{64}$' then raise exception 'Bad secret hash.'; end if;
  insert into private.secrets (key, value) values ('telegram_webhook_sha256', p_hash)
    on conflict (key) do update set value = excluded.value;
  perform public.audit('telegram_webhook_connect', 'private.secrets', 'telegram_webhook_sha256');
end;
$$;

-- ---------------------------------------------------------------------------
-- Strategies (rules live in the engine; switches and parameters live here)
-- ---------------------------------------------------------------------------
create table public.strategies (
  id              uuid primary key default gen_random_uuid(),
  key             text not null unique check (key ~ '^[a-z_]{2,40}$'),
  name            text not null,
  family          text not null,
  description     jsonb not null default '{}'::jsonb,
  enabled         boolean not null default false,
  implemented     boolean not null default false,
  current_version integer not null default 1,
  sort            integer not null default 0,
  updated_at      timestamptz not null default now()
);
create trigger strategies_touch before update on public.strategies for each row execute function public.touch_updated_at();
create trigger strategies_audit after update on public.strategies for each row execute function public.audit_row();

create table public.strategy_versions (
  id          uuid primary key default gen_random_uuid(),
  strategy_id uuid not null references public.strategies (id) on delete cascade,
  version     integer not null,
  params      jsonb not null default '{}'::jsonb,
  notes       text check (notes is null or char_length(notes) <= 1000),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (strategy_id, version)
);
create trigger strategy_versions_audit after insert on public.strategy_versions for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Market data sources (no secrets here: API keys live on the engine host)
-- ---------------------------------------------------------------------------
create table public.market_data_sources (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  kind        text not null check (kind in ('live', 'historical', 'news', 'correlated')),
  base_url    text,
  enabled     boolean not null default false,
  priority    integer not null default 0,
  limits      text check (limits is null or char_length(limits) <= 2000),
  last_ok_at  timestamptz,
  last_error  text,
  created_at  timestamptz not null default now()
);
create trigger market_data_sources_audit after insert or update or delete on public.market_data_sources for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- News events (filled by the news worker or entered by the admin)
-- ---------------------------------------------------------------------------
create table public.news_events (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(name) between 2 and 160),
  country          text not null default 'US' check (char_length(country) <= 8),
  impact           text not null check (impact in ('low', 'medium', 'high')),
  scheduled_at     timestamptz not null,
  actual           text,
  forecast         text,
  previous         text,
  revised_previous text,
  source           text,
  published_at     timestamptz,
  created_at       timestamptz not null default now(),
  unique (name, country, scheduled_at)
);
create index news_events_time on public.news_events (scheduled_at);

-- What was known before the release (forecasts are kept, never overwritten).
create table public.news_snapshots (
  id          bigint generated always as identity primary key,
  event_id    uuid not null references public.news_events (id) on delete cascade,
  captured_at timestamptz not null default now(),
  forecast    text,
  previous    text,
  actual      text,
  source      text
);
create index news_snapshots_event on public.news_snapshots (event_id, captured_at);

-- ---------------------------------------------------------------------------
-- Signals (written only by the engine). Users see the final signal only.
-- ---------------------------------------------------------------------------
create table public.trading_signals (
  id         uuid primary key default gen_random_uuid(),
  symbol     text not null default 'XAUUSD',
  direction  text not null check (direction in ('buy', 'sell')),
  entry      numeric(14, 4) not null,
  sl         numeric(14, 4) not null,
  tp1        numeric(14, 4) not null,
  tp2        numeric(14, 4),
  tp3        numeric(14, 4),
  status     text not null default 'active' check (status in ('active', 'tp1', 'tp2', 'tp3', 'stopped', 'breakeven', 'invalidated', 'closed')),
  created_at timestamptz not null default now(),
  closed_at  timestamptz,
  dedupe_key text unique
);
create index trading_signals_time on public.trading_signals (created_at desc);

create table public.signal_analysis (
  signal_id uuid primary key references public.trading_signals (id) on delete cascade,
  details   jsonb not null default '{}'::jsonb
);

create table public.signal_updates (
  id         uuid primary key default gen_random_uuid(),
  signal_id  uuid not null references public.trading_signals (id) on delete cascade,
  kind       text not null check (kind in ('entry', 'tp1', 'tp2', 'tp3', 'stopped', 'breakeven', 'trailing', 'invalidated', 'closed')),
  price      numeric(14, 4),
  new_sl     numeric(14, 4),
  reason     text,
  created_at timestamptz not null default now(),
  dedupe_key text unique
);
create index signal_updates_signal on public.signal_updates (signal_id, created_at);

create table public.telegram_deliveries (
  id         bigint generated always as identity primary key,
  signal_id  uuid references public.trading_signals (id) on delete set null,
  update_id  uuid references public.signal_updates (id) on delete set null,
  user_id    uuid references public.profiles (id) on delete set null,
  chat_id    bigint not null,
  status     text not null check (status in ('sent', 'failed', 'skipped')),
  error      text,
  dedupe_key text unique,
  created_at timestamptz not null default now()
);
create index telegram_deliveries_time on public.telegram_deliveries (created_at desc);

-- ---------------------------------------------------------------------------
-- Backtests (jobs created by the admin, run by the backtesting worker)
-- ---------------------------------------------------------------------------
create table public.backtest_jobs (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 2 and 120),
  strategy_keys  text[] not null check (cardinality(strategy_keys) between 1 and 20),
  timeframes     text[] not null check (cardinality(timeframes) between 1 and 9),
  date_from      date not null,
  date_to        date not null,
  params         jsonb not null default '{}'::jsonb,
  data_source_id uuid references public.market_data_sources (id) on delete set null,
  status         text not null default 'queued' check (status in ('queued', 'running', 'paused', 'cancelled', 'done', 'failed')),
  progress       numeric(5, 2) not null default 0 check (progress between 0 and 100),
  error          text,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  started_at     timestamptz,
  finished_at    timestamptz,
  check (date_to >= date_from)
);
create index backtest_jobs_list on public.backtest_jobs (created_at desc);

create or replace function public.limit_backtest_jobs()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  active integer;
begin
  if new.status in ('queued', 'running', 'paused') and (tg_op = 'INSERT' or old.status not in ('queued', 'running', 'paused')) then
    select count(*) into active from public.backtest_jobs where status in ('queued', 'running', 'paused') and id <> new.id;
    if active >= 10 then raise exception 'There are already 10 backtest jobs. Finish or cancel one first.'; end if;
  end if;
  return new;
end;
$$;
create trigger backtest_jobs_limit before insert or update on public.backtest_jobs for each row execute function public.limit_backtest_jobs();
create trigger backtest_jobs_audit after insert or update of status on public.backtest_jobs for each row execute function public.audit_row();

create table public.backtest_results (
  job_id     uuid primary key references public.backtest_jobs (id) on delete cascade,
  metrics    jsonb not null default '{}'::jsonb,
  report     text,
  created_at timestamptz not null default now()
);

create table public.backtest_trades (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references public.backtest_jobs (id) on delete cascade,
  strategy    text not null,
  timeframe   text not null,
  direction   text not null check (direction in ('buy', 'sell')),
  opened_at   timestamptz not null,
  closed_at   timestamptz,
  entry       numeric(14, 4) not null,
  sl          numeric(14, 4) not null,
  tp1         numeric(14, 4),
  tp2         numeric(14, 4),
  tp3         numeric(14, 4),
  outcome     text check (outcome in ('tp1', 'tp2', 'tp3', 'sl', 'breakeven', 'open', 'invalidated')),
  r_multiple  numeric(10, 4),
  session     text,
  explanation text
);
create index backtest_trades_job on public.backtest_trades (job_id, opened_at);

create table public.backtest_images (
  id       uuid primary key default gen_random_uuid(),
  job_id   uuid not null references public.backtest_jobs (id) on delete cascade,
  trade_id uuid references public.backtest_trades (id) on delete cascade,
  path     text not null,
  caption  text
);

-- ---------------------------------------------------------------------------
-- Workers: heartbeats and logs (written by the engine host)
-- ---------------------------------------------------------------------------
create table public.worker_heartbeats (
  worker    text primary key check (worker ~ '^[a-z_]{2,40}$'),
  status    text not null default 'ok',
  last_seen timestamptz not null default now(),
  info      jsonb not null default '{}'::jsonb
);

create table public.machine_logs (
  id         bigint generated always as identity primary key,
  worker     text not null,
  level      text not null check (level in ('debug', 'info', 'warning', 'error')),
  message    text not null,
  details    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index machine_logs_time on public.machine_logs (created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.audit_logs enable row level security;
alter table public.machine_settings enable row level security;
alter table public.machine_plans enable row level security;
alter table public.payment_methods enable row level security;
alter table public.payments enable row level security;
alter table public.subscriptions enable row level security;
alter table public.telegram_links enable row level security;
alter table public.telegram_link_tokens enable row level security;
alter table public.strategies enable row level security;
alter table public.strategy_versions enable row level security;
alter table public.market_data_sources enable row level security;
alter table public.news_events enable row level security;
alter table public.news_snapshots enable row level security;
alter table public.trading_signals enable row level security;
alter table public.signal_analysis enable row level security;
alter table public.signal_updates enable row level security;
alter table public.telegram_deliveries enable row level security;
alter table public.backtest_jobs enable row level security;
alter table public.backtest_results enable row level security;
alter table public.backtest_trades enable row level security;
alter table public.backtest_images enable row level security;
alter table public.worker_heartbeats enable row level security;
alter table public.machine_logs enable row level security;

create policy audit_logs_admin on public.audit_logs for select to authenticated using (public.is_admin());

create policy machine_settings_admin on public.machine_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy machine_plans_read on public.machine_plans for select using (published or public.is_admin());
create policy machine_plans_admin on public.machine_plans for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy payment_methods_read on public.payment_methods for select using (published or public.is_admin());
create policy payment_methods_admin on public.payment_methods for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- People see and submit only their own payments; reviewing is done through admin_review_payment.
create policy payments_read on public.payments for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy payments_submit on public.payments for insert to authenticated with check (user_id = auth.uid());

create policy subscriptions_read on public.subscriptions for select to authenticated using (user_id = auth.uid() or public.is_admin());

create policy telegram_links_read on public.telegram_links for select to authenticated using (user_id = auth.uid() or public.is_admin());
-- telegram_link_tokens: no policies (only the security definer functions use it).

create policy strategies_admin on public.strategies for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy strategy_versions_admin on public.strategy_versions for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy market_data_sources_admin on public.market_data_sources for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy news_events_admin on public.news_events for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy news_snapshots_admin on public.news_snapshots for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Subscribers see the signals sent while their subscription was active.
create policy trading_signals_read on public.trading_signals for select to authenticated using (
  public.is_admin() or exists (
    select 1 from public.subscriptions s
    where s.user_id = auth.uid() and s.status = 'active' and trading_signals.created_at >= s.starts_at and trading_signals.created_at < s.ends_at
  )
);
create policy signal_updates_read on public.signal_updates for select to authenticated using (
  public.is_admin() or exists (
    select 1 from public.trading_signals g join public.subscriptions s on s.user_id = auth.uid() and s.status = 'active'
    where g.id = signal_updates.signal_id and g.created_at >= s.starts_at and g.created_at < s.ends_at
  )
);
create policy signal_analysis_admin on public.signal_analysis for select to authenticated using (public.is_admin());
create policy telegram_deliveries_admin on public.telegram_deliveries for select to authenticated using (public.is_admin());

create policy backtest_jobs_admin on public.backtest_jobs for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy backtest_results_admin on public.backtest_results for select to authenticated using (public.is_admin());
create policy backtest_trades_admin on public.backtest_trades for select to authenticated using (public.is_admin());
create policy backtest_images_admin on public.backtest_images for select to authenticated using (public.is_admin());
create policy worker_heartbeats_admin on public.worker_heartbeats for select to authenticated using (public.is_admin());
create policy machine_logs_admin on public.machine_logs for select to authenticated using (public.is_admin());

revoke all on function public.admin_review_payment(uuid, boolean, text) from public, anon;
revoke all on function public.admin_subscription_action(uuid, text, integer, text) from public, anon;
revoke all on function public.create_telegram_link_token() from public, anon;
revoke all on function public.unlink_telegram() from public, anon;
revoke all on function public.admin_set_bot_secret(text) from public, anon;
revoke all on function public.attach_payment_invoice(uuid, text) from public, anon;
revoke all on function public.admin_set_payment_secret(text) from public, anon;
grant execute on function public.attach_payment_invoice(uuid, text) to authenticated;
grant execute on function public.admin_set_payment_secret(text) to authenticated;
grant execute on function public.admin_review_payment(uuid, boolean, text) to authenticated;
grant execute on function public.admin_subscription_action(uuid, text, integer, text) to authenticated;
grant execute on function public.create_telegram_link_token() to authenticated;
grant execute on function public.unlink_telegram() to authenticated;
grant execute on function public.admin_set_bot_secret(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Starting settings: safe defaults, all editable in the admin.
-- Everything is OFF until the admin switches it on.
-- ---------------------------------------------------------------------------
insert into public.machine_settings (key, value) values
  ('controls', '{"master": false, "auto": false, "scanner": false, "signals": false, "telegram": false, "backtesting": false}'),
  ('consensus', '{"mode": "strict", "min_agree": 3}'),
  ('risk', '{"min_rr": 2, "max_signals_per_day": 3, "atr_period": 14, "sl_atr_min": 0.5, "sl_atr_max": 3, "max_spread_points": null, "late_entry_atr": 0.5, "stale_data_seconds": 120}'),
  ('news', '{"mode": "protection", "impacts": ["high"], "before_minutes": 30, "after_minutes": 30}'),
  ('timeframes', '{"context": ["D1", "H4"], "setup": ["H1", "M15"], "entry": ["M5", "M1"]}'),
  ('sessions', '{"display_tz": "Africa/Mogadishu", "second_tz": "America/New_York", "list": [{"key": "asia", "name": "Asian (Tokyo)", "tz": "Asia/Tokyo", "start": "09:00", "end": "18:00"}, {"key": "london", "name": "London", "tz": "Europe/London", "start": "08:00", "end": "17:00"}, {"key": "newyork", "name": "New York", "tz": "America/New_York", "start": "08:00", "end": "17:00"}]}'),
  ('market_hours', '{"tz": "America/New_York", "open_day": 0, "open_time": "18:00", "close_day": 5, "close_time": "17:00", "break_start": "17:00", "break_end": "18:00"}'),
  ('payments', '{"auto_activate": false}')
on conflict (key) do nothing;

insert into public.strategies (key, name, family, sort, description) values
  ('ict', 'ICT', 'ict', 1, '{"en": "Liquidity, FVG, order blocks, MSS, kill zones, OTE.", "so": "Liquidity, FVG, order blocks, MSS, kill zones, OTE.", "ar": "السيولة، الفجوات، كتل الأوامر، تحوّل الهيكل، مناطق القتل، OTE."}'),
  ('smc', 'Smart Money Concepts', 'smc', 2, '{"en": "BOS, CHoCH, internal and external structure, supply and demand.", "so": "BOS, CHoCH, qaab-dhismeedka gudaha iyo dibadda, supply iyo demand.", "ar": "كسر الهيكل وتغيّره، الهيكل الداخلي والخارجي، العرض والطلب."}'),
  ('smt', 'SMT Divergence', 'smt', 3, '{"en": "XAUUSD against DXY and correlated markets.", "so": "XAUUSD iyo DXY iyo suuqyada la xiriira.", "ar": "XAUUSD مقابل DXY والأسواق المرتبطة."}'),
  ('amd', 'AMD (Power of Three)', 'amd', 4, '{"en": "Accumulation, manipulation, distribution by session.", "so": "Accumulation, manipulation, distribution session kasta.", "ar": "التجميع والتلاعب والتوزيع حسب الجلسة."}'),
  ('sr', 'Support & Resistance', 'sr', 5, '{"en": "Major and minor levels, flip zones, breakout and retest.", "so": "Heerarka waaweyn iyo kuwa yaryar, flip zones, breakout iyo retest.", "ar": "المستويات الرئيسية والثانوية، مناطق التبدّل، الاختراق وإعادة الاختبار."}'),
  ('price_action', 'Price Action', 'price_action', 6, '{"en": "Engulfing, pin bars, inside bars, momentum and rejection.", "so": "Engulfing, pin bars, inside bars, momentum iyo rejection.", "ar": "الابتلاع، الدبوس، الشمعة الداخلية، الزخم والرفض."}'),
  ('technical', 'Technical indicators', 'technical', 7, '{"en": "ATR, RSI, MACD, moving averages, VWAP, Fibonacci. Never trade alone.", "so": "ATR, RSI, MACD, moving averages, VWAP, Fibonacci. Keligood ganacsi ma sameeyaan.", "ar": "ATR وRSI وMACD والمتوسطات وVWAP وفيبوناتشي. لا تُنشئ صفقة وحدها."}'),
  ('news', 'News & fundamentals', 'news', 8, '{"en": "Economic events, surprise vs forecast, reaction after release.", "so": "Dhacdooyinka dhaqaalaha, natiijada iyo saadaasha, falcelinta kadib.", "ar": "الأحداث الاقتصادية، المفاجأة مقابل التوقع، ردّ الفعل بعد الصدور."}')
on conflict (key) do nothing;

insert into public.strategy_versions (strategy_id, version, params, notes)
select id, 1, '{}'::jsonb, 'Created empty. The engine defines the parameters when the strategy is built.' from public.strategies
on conflict (strategy_id, version) do nothing;

-- The product itself (not published until the admin is ready).
insert into public.products (slug, kind, name, summary, description, price, currency, featured, published, sort, tags)
values (
  'xauusd-machine', 'machine',
  '{"en": "XAUUSD AI Trading Machine", "so": "Mashiinka Ganacsiga XAUUSD (AI)", "ar": "آلة تداول XAUUSD الذكية"}',
  '{"en": "Automated Gold market analysis, advanced trading intelligence, historical backtesting and real-time Telegram signals.", "so": "Falanqayn toos ah oo suuqa dahabka, garasho ganacsi oo heer sare ah, backtesting taariikhi ah iyo signals Telegram ah oo waqtigooda yimaada.", "ar": "تحليل آلي لسوق الذهب، وذكاء تداول متقدم، واختبار تاريخي، وإشارات فورية عبر تيليجرام."}',
  '{"en": "## What the machine does\n\nThe machine watches XAUUSD (Gold) around the clock while the market is open. It studies market structure, liquidity, sessions and economic news, compares several trading strategies, and checks every possible entry before it becomes a signal. When no setup is clear, it sends nothing: **no trade is better than a weak trade.**\n\n## How a signal reaches you\n\n1. Create a free account.\n2. Choose a plan and pay.\n3. The admin checks your payment and activates your access.\n4. Connect your Telegram account.\n5. You receive BUY or SELL signals with entry, stop loss and three targets, plus updates when a target or the stop loss is reached.\n\n## Strategies studied\n\nICT, Smart Money Concepts, SMT divergence, AMD, support and resistance, price action, technical indicators and economic news. Each strategy is tested on its own history before it is trusted.\n\n## Honest results\n\nBacktest reports are published here only when they come from real historical data. Past results never guarantee future results.\n\nThe machine sends signals only. It never connects to or trades in your broker account.", "so": "## Waxa mashiinku qabto\n\nMashiinku wuxuu la socdaa XAUUSD (dahabka) maalin iyo habeen inta suuqu furan yahay. Wuxuu barataa qaab-dhismeedka suuqa, liquidity-ga, session-yada iyo wararka dhaqaalaha, wuxuu is barbar dhigaa dhowr strategy, wuxuuna hubiyaa entry kasta ka hor inta uusan noqon signal. Marka setup cad uusan jirin, waxba ma diro: **ganacsi la''aan ayaa ka wanaagsan ganacsi daciif ah.**\n\n## Sida signal-ku kuu soo gaaro\n\n1. Samayso akoon bilaash ah.\n2. Dooro qorshe oo lacagta bixi.\n3. Admin-ku wuu hubinayaa lacag-bixintaada, kadibna wuu kuu furayaa.\n4. Ku xir akoonkaaga Telegram.\n5. Waxaad helaysaa signals BUY ama SELL ah oo leh entry, stop loss iyo saddex target, iyo warbixin marka target ama stop loss la gaaro.\n\n## Strategy-yada la barto\n\nICT, Smart Money Concepts, SMT divergence, AMD, support iyo resistance, price action, technical indicators iyo wararka dhaqaalaha. Strategy kasta waxaa lagu tijaabiyaa taariikhdiisa ka hor intaan lagu kalsoonaan.\n\n## Natiijooyin daacad ah\n\nWarbixinnada backtest-ka halkan waxaa lagu daabacaa oo keliya marka ay ka yimaadaan xog taariikhi ah oo dhab ah. Natiijooyinkii hore ma dammaanad qaadaan kuwa mustaqbalka.\n\nMashiinku signals oo keliya ayuu diraa. Waligiis kuma xirmo, mana ka ganacsado akoonkaaga broker-ka.", "ar": "## ماذا تفعل الآلة\n\nتراقب الآلة XAUUSD (الذهب) على مدار الساعة طالما السوق مفتوح. تدرس هيكل السوق والسيولة والجلسات والأخبار الاقتصادية، وتقارن عدة استراتيجيات، وتفحص كل دخول محتمل قبل أن يصبح إشارة. وعندما لا يكون هناك إعداد واضح لا ترسل شيئاً: **عدم التداول أفضل من صفقة ضعيفة.**\n\n## كيف تصلك الإشارة\n\n1. أنشئ حساباً مجانياً.\n2. اختر خطة وادفع.\n3. يتحقق المسؤول من دفعتك ويفعّل اشتراكك.\n4. اربط حسابك في تيليجرام.\n5. تصلك إشارات شراء أو بيع مع الدخول ووقف الخسارة وثلاثة أهداف، وتحديثات عند بلوغ هدف أو وقف الخسارة.\n\n## الاستراتيجيات المدروسة\n\nICT، ومفاهيم الأموال الذكية، وتباعد SMT، وAMD، والدعم والمقاومة، وحركة السعر، والمؤشرات الفنية، والأخبار الاقتصادية. تُختبر كل استراتيجية على تاريخها قبل الوثوق بها.\n\n## نتائج صادقة\n\nلا تُنشر تقارير الاختبار هنا إلا إذا جاءت من بيانات تاريخية حقيقية. النتائج السابقة لا تضمن النتائج المستقبلية.\n\nترسل الآلة إشارات فقط، ولا تتصل بحسابك لدى الوسيط ولا تتداول فيه."}',
  null, 'USD', true, false, 0, array['XAUUSD', 'Gold', 'Telegram']
)
on conflict (slug) do nothing;

insert into public.pages (slug, title, intro, body) values (
  'risk-disclosure',
  '{"en": "Risk disclosure", "so": "Digniinta khatarta", "ar": "إفصاح المخاطر"}',
  '{"en": "Please read this before you use trading signals.", "so": "Fadlan akhri tan ka hor intaadan isticmaalin signals-ka ganacsiga.", "ar": "يُرجى قراءة هذا قبل استخدام إشارات التداول."}',
  '{"en": "## Trading is risky\n\nTrading Gold (XAUUSD) and other leveraged products can lose you more money than you expect, quickly. Only trade with money you can afford to lose.\n\n## Signals are not advice\n\nThe signals are information produced by an automated analysis system. They are not personal financial advice. You decide whether to trade, how much and when.\n\n## No guarantee\n\nNo strategy wins every time. Backtests and past results do not guarantee future results. Market conditions, spreads, slippage and news can make real results very different.\n\n## Signals only\n\nThe machine never connects to or trades in your broker account. You place and manage your own trades.\n\n## Delays and outages\n\nSignals depend on market data, the internet and Telegram. Messages can arrive late or not at all.", "so": "## Ganacsigu khatar buu leeyahay\n\nKa ganacsiga dahabka (XAUUSD) iyo alaabta kale ee leverage-ka leh waxay kaa lumin kartaa lacag ka badan inta aad filayso, si degdeg ahna. Ku ganacso oo keliya lacag aad awoodi karto inay kaa lunto.\n\n## Signals-ku talo ma aha\n\nSignals-ku waa xog uu soo saaro nidaam falanqayn toos ah. Ma aha talo maaliyadeed oo shakhsi ah. Adiga ayaa go''aansada inaad ganacsato, inta iyo goorta.\n\n## Dammaanad ma jirto\n\nStrategy-na mar walba ma guulaysto. Backtest-ka iyo natiijooyinkii hore ma dammaanad qaadaan natiijooyinka mustaqbalka. Xaaladda suuqa, spread-ka, slippage-ka iyo wararku waxay ka dhigi karaan natiijooyinka dhabta ah kuwo aad u kala duwan.\n\n## Signals oo keliya\n\nMashiinku waligiis kuma xirmo, mana ka ganacsado akoonkaaga broker-ka. Adiga ayaa dhiga oo maamula ganacsigaaga.\n\n## Dib u dhac iyo go''itaan\n\nSignals-ku waxay ku xiran yihiin xogta suuqa, internet-ka iyo Telegram. Fariimuhu way soo daahi karaan ama ma iman karaan.", "ar": "## التداول محفوف بالمخاطر\n\nقد يفقدك تداول الذهب (XAUUSD) والمنتجات ذات الرافعة أموالاً أكثر مما تتوقع وبسرعة. لا تتداول إلا بمال يمكنك تحمّل خسارته.\n\n## الإشارات ليست نصيحة\n\nالإشارات معلومات ينتجها نظام تحليل آلي، وليست نصيحة مالية شخصية. أنت من يقرر التداول ومقداره وتوقيته.\n\n## لا ضمان\n\nلا توجد استراتيجية تربح دائماً. الاختبارات والنتائج السابقة لا تضمن النتائج المستقبلية. قد تجعل ظروف السوق والفروق والانزلاق والأخبار النتائج الحقيقية مختلفة جداً.\n\n## إشارات فقط\n\nلا تتصل الآلة بحسابك لدى الوسيط ولا تتداول فيه. أنت من يفتح صفقاته ويديرها.\n\n## التأخير والانقطاع\n\nتعتمد الإشارات على بيانات السوق والإنترنت وتيليجرام، وقد تتأخر الرسائل أو لا تصل."}'
)
on conflict (slug) do nothing;
