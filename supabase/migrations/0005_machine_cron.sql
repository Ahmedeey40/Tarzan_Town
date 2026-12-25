-- =============================================================================
-- Start the engine every minute: pg_cron calls the Edge Function "machine" with
-- a random secret kept in Vault. Only the secret's hash is stored in the
-- database tables; nobody needs to see or copy the secret.
-- Apply on Supabase only (needs pg_cron, pg_net and Vault).
-- =============================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

do $$
declare
  secret text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if exists (select 1 from vault.secrets where name = 'machine_cron_secret') then
    perform vault.update_secret((select id from vault.secrets where name = 'machine_cron_secret'), secret);
  else
    perform vault.create_secret(secret, 'machine_cron_secret', 'Trading machine: pg_cron to the Edge Function');
  end if;
  insert into private.secrets (key, value) values ('machine_cron_sha256', public.sha256_hex(secret))
    on conflict (key) do update set value = excluded.value;
end;
$$;

select cron.unschedule('machine-tick') where exists (select 1 from cron.job where jobname = 'machine-tick');
select cron.schedule(
  'machine-tick',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://eqfirqjocypheknktmos.supabase.co/functions/v1/machine',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-machine-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'machine_cron_secret')
    ),
    body := '{"task": "tick"}'::jsonb,
    timeout_milliseconds := 60000
  );
  $$
);
