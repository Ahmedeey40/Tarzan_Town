-- Session messages, SignalNest style: no status message every few minutes. Telegram gets one message when a
-- trading session opens and one when it ends (with the entries that came out of it). Admins see the live
-- state any time with /xauusd and /btc. Recipients: admins and members with an active machine plan.

CREATE TABLE IF NOT EXISTS private.session_messages_sent (
  key text PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT now()
);

-- Is the XAUUSD market open at p_ts (Admin → Market hours: weekly open/close and the daily break)?
CREATE OR REPLACE FUNCTION private.xau_market_open(p_ts timestamptz)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  mh jsonb := coalesce((SELECT value FROM public.machine_settings WHERE key = 'market_hours'), '{}'::jsonb);
  tz text := coalesce(mh->>'tz', 'America/New_York');
  loc timestamp := p_ts AT TIME ZONE tz;
  dow int := extract(dow FROM loc)::int;
  t time := loc::time;
  open_day int := coalesce((mh->>'open_day')::int, 0);
  close_day int := coalesce((mh->>'close_day')::int, 5);
  open_t time := coalesce(nullif(mh->>'open_time', ''), '18:00')::time;
  close_t time := coalesce(nullif(mh->>'close_time', ''), '17:00')::time;
  b_start time := nullif(mh->>'break_start', '')::time;
  b_end time := nullif(mh->>'break_end', '')::time;
  -- minutes since the weekly open, counted in local time
  since int := ((dow - open_day + 7) % 7) * 1440 + extract(epoch FROM (t - open_t))::int / 60;
  span int := ((close_day - open_day + 7) % 7) * 1440 + extract(epoch FROM (close_t - open_t))::int / 60;
BEGIN
  IF since < 0 THEN since := since + 7 * 1440; END IF;
  IF since >= span THEN RETURN false; END IF;
  IF b_start IS NOT NULL AND b_end IS NOT NULL AND t >= b_start AND t < b_end THEN RETURN false; END IF;
  RETURN true;
END;
$$;

-- "28/12 11:00 SO · 03:00 NY"
CREATE OR REPLACE FUNCTION private.two_zones(p_ts timestamptz)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT to_char(p_ts AT TIME ZONE 'Africa/Mogadishu', 'DD/MM HH24:MI') || ' SO · '
      || to_char(p_ts AT TIME ZONE 'America/New_York', 'HH24:MI') || ' NY';
$$;

-- Every message due this minute. Opens are sent in the first 10 minutes of a session, ends in the first
-- 10 minutes after it; the key makes each one go out once.
CREATE OR REPLACE FUNCTION private.session_messages(p_now timestamptz DEFAULT now())
RETURNS SETOF jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  ses jsonb := coalesce((SELECT value->'list' FROM public.machine_settings WHERE key = 'sessions'), '[]'::jsonb);
  s jsonb; d date; st timestamptz; en timestamptz;
BEGIN
  FOR s IN SELECT * FROM jsonb_array_elements(ses) LOOP
    FOREACH d IN ARRAY ARRAY[(p_now AT TIME ZONE (s->>'tz'))::date, (p_now AT TIME ZONE (s->>'tz'))::date - 1] LOOP
      st := (d + (s->>'start')::time) AT TIME ZONE (s->>'tz');
      en := (d + (s->>'end')::time) AT TIME ZONE (s->>'tz');
      IF en <= st THEN en := en + interval '1 day'; END IF;
      IF p_now >= st AND p_now < st + interval '10 minutes' AND private.xau_market_open(p_now) THEN
        RETURN NEXT private.session_text('open', s->>'name', s->>'key', st, en, p_now);
      ELSIF p_now >= en AND p_now < en + interval '10 minutes' AND private.xau_market_open(en - interval '1 minute') THEN
        RETURN NEXT private.session_text('end', s->>'name', s->>'key', st, en, p_now);
      END IF;
    END LOOP;
  END LOOP;
END;
$$;

-- The words of one open or end message.
CREATE OR REPLACE FUNCTION private.session_text(kind text, sname text, skey text, w_start timestamptz, w_end timestamptz, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  ses jsonb := coalesce((SELECT value->'list' FROM public.machine_settings WHERE key = 'sessions'), '[]'::jsonb);
  btc jsonb := coalesce((SELECT value FROM public.machine_settings WHERE key = 'btc'), '{}'::jsonb);
  body text := ''; line text; n int := 0; on_list text; last_bar timestamptz;
  nx_name text; nx_at timestamptz; beat jsonb;
  r record;
BEGIN
  -- The next session that starts after now while the market is open (up to four days ahead: weekends).
  SELECT x.name, x.at INTO nx_name, nx_at FROM (
    SELECT e->>'name' AS name, ((((p_now AT TIME ZONE (e->>'tz'))::date + dd) + (e->>'start')::time) AT TIME ZONE (e->>'tz')) AS at
    FROM jsonb_array_elements(ses) e, generate_series(0, 4) dd
  ) x WHERE x.at > p_now AND private.xau_market_open(x.at) ORDER BY x.at LIMIT 1;

  IF kind = 'open' THEN
    SELECT string_agg(st2.name, ', ' ORDER BY st2.sort), count(*) INTO on_list, n
      FROM public.strategies st2
     WHERE st2.enabled AND st2.implemented AND st2.key NOT IN ('crypto_trend', 'btc_setup', 'technical', 'news');
    SELECT max(t) INTO last_bar FROM public.market_candles WHERE symbol = 'XAUUSD' AND tf = 'M5';
    body := '🟢 ' || sname || ' way furantay' || chr(10) || private.two_zones(w_start) || chr(10) || chr(10)
         || '🥇 XAUUSD · M5 entry, H1 setup, H4 context' || chr(10)
         || coalesce(n, 0) || ' strategy ayaa shidan: ' || coalesce(on_list, '—');
    IF last_bar IS NULL OR last_bar < p_now - interval '15 minutes' THEN
      body := body || chr(10) || '⚠️ Xogta suuqa ma imanayso. Signal ma baxayo ilaa ay soo noqoto.';
    END IF;
    IF btc->>'visibility' = 'public' AND (btc->>'customer_delivery_enabled')::boolean IS TRUE AND (btc->>'member_telegram_enabled')::boolean IS TRUE THEN
      line := '';
      FOR beat IN SELECT jsonb_build_object('w', worker, 'p', info->>'progress', 'r', info->>'required', 'd', info->>'direction', 's', status)
                    FROM public.worker_heartbeats WHERE worker IN ('btc_day_trade', 'btc_scalp') ORDER BY worker LOOP
        line := line || CASE WHEN beat->>'w' = 'btc_day_trade' THEN '☀️ Day Trade ' ELSE ' · ⚡ Scalp ' END
             || CASE WHEN beat->>'s' = 'off' THEN 'OFF' ELSE coalesce(beat->>'p', '0') || '/' || coalesce(beat->>'r', '7')
                  || coalesce(' ' || upper(nullif(beat->>'d', '')), '') END;
      END LOOP;
      IF line <> '' THEN body := body || chr(10) || chr(10) || '🪙 BTCUSD: ' || ltrim(line, ' ·'); END IF;
    END IF;
    body := body || chr(10) || chr(10) || 'Weli ha gelin: sug signal-ka entry-ga 🔔.';
  ELSE
    n := 0; line := '';
    FOR r IN SELECT ts.symbol, ts.direction, ts.entry, ts.created_at,
                    coalesce(stn.name, CASE sa.details->>'strategy' WHEN 'btc_day_trade' THEN 'Day Trade' WHEN 'btc_scalp' THEN 'Scalp' ELSE sa.details->>'strategy' END, '') AS strategy
               FROM public.trading_signals ts
               LEFT JOIN public.signal_analysis sa ON sa.signal_id = ts.id
               LEFT JOIN public.strategies stn ON stn.key = sa.details->>'strategy'
              WHERE ts.created_at >= w_start AND ts.created_at < w_end AND ts.review IN ('auto', 'approved')
              ORDER BY ts.created_at LOOP
      n := n + 1;
      line := line || chr(10) || CASE WHEN r.symbol = 'BTCUSD' THEN '🪙 ' ELSE '🥇 ' END || r.symbol || ' ' || upper(r.direction)
           || CASE WHEN r.strategy <> '' THEN ' · ' || r.strategy ELSE '' END
           || ' · entry ' || to_char(r.entry, 'FM999999990.00') || ' · ' || to_char(r.created_at AT TIME ZONE 'Africa/Mogadishu', 'HH24:MI') || ' SO';
    END LOOP;
    body := '🔚 ' || sname || ' way dhammaatay: ' || CASE WHEN n = 0 THEN 'entry ma bixin' WHEN n = 1 THEN '1 entry ayaa baxay' ELSE n || ' entry ayaa baxay' END
         || chr(10) || private.two_zones(w_end) || chr(10)
         || CASE WHEN n = 0 THEN chr(10) || 'Setup dhammaystiran ma jirin, sidaas darteed trade lama dirin. Trade la''aan ayaa ka wanaagsan trade khaldan.'
                 ELSE line END;
  END IF;
  IF nx_name IS NOT NULL THEN
    body := body || chr(10) || chr(10) || 'Xiga: ' || nx_name || ', ' || private.two_zones(nx_at) || '.';
  END IF;
  RETURN jsonb_build_object('key', kind || ':' || skey || ':' || to_char(w_start AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI'), 'message', body);
END;
$$;

-- Sends this minute's message once (Admin → Controls: master and Telegram must be ON).
CREATE OR REPLACE FUNCTION private.push_session_messages()
RETURNS text
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  ctl jsonb := coalesce((SELECT value FROM public.machine_settings WHERE key = 'controls'), '{}'::jsonb);
  m jsonb;
  sent text := '';
BEGIN
  IF NOT coalesce((ctl->>'master')::boolean AND (ctl->>'telegram')::boolean, false) THEN RETURN 'off'; END IF;
  FOR m IN SELECT * FROM private.session_messages(now()) LOOP
    INSERT INTO private.session_messages_sent (key) VALUES (m->>'key') ON CONFLICT DO NOTHING;
    CONTINUE WHEN NOT FOUND;
    PERFORM net.http_post(
      url := 'https://eqfirqjocypheknktmos.supabase.co/functions/v1/machine-status',
      headers := jsonb_build_object('content-type', 'application/json',
        'x-machine-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'machine_cron_secret')),
      body := jsonb_build_object('message', m->>'message', 'audience', 'members'));
    sent := sent || ' ' || (m->>'key');
  END LOOP;
  RETURN CASE WHEN sent = '' THEN 'none' ELSE 'sent' || sent END;
END;
$$;

REVOKE ALL ON FUNCTION private.xau_market_open(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.two_zones(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.session_messages(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.session_text(text, text, text, timestamptz, timestamptz, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.push_session_messages() FROM PUBLIC;

SELECT cron.schedule('session-messages', '* * * * *', 'select private.push_session_messages()');
