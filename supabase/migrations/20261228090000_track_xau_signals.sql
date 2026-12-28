-- Follows every live XAUUSD signal (all strategies except BBR + FVG, which keeps its own one-target tracker) with
-- the same exit plan as the machine and the backtests (Admin → Trade): stop checked first, only the stop on the
-- fill candle, TP1 closes tp1_close_pct and moves the stop to entry, TP2 closes tp2_close_pct, TP3 the rest,
-- max_hold_intraday_hours as a time limit. Each step is stored once in signal_updates and sent once to Telegram
-- (admins and active members); a step older than 30 minutes is stored but not sent.

CREATE OR REPLACE FUNCTION public.track_xau_signals()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  tr jsonb := coalesce((SELECT value FROM public.machine_settings WHERE key = 'trade'), '{}'::jsonb);
  ctl jsonb := coalesce((SELECT value FROM public.machine_settings WHERE key = 'controls'), '{}'::jsonb);
  min_sp float8 := coalesce((tr->>'min_spread')::float8, 0.15);
  slip float8 := coalesce((tr->>'slippage')::float8, 0.03);
  p1 float8 := coalesce((tr->>'tp1_close_pct')::float8, 33) / 100;
  p2 float8 := coalesce((tr->>'tp2_close_pct')::float8, 33) / 100;
  be_mode text := coalesce(tr->>'breakeven', 'tp1');
  lock_r float8 := coalesce((tr->>'breakeven_lock_r')::float8, 0);
  hold interval := make_interval(hours => coalesce((tr->>'max_hold_intraday_hours')::int, 24));
  telegram_on boolean := coalesce((ctl->>'master')::boolean AND (ctl->>'telegram')::boolean, false);
  s record; b record; ev jsonb; evs jsonb;
  d int; e float8; risk float8; sl float8; spd float8;
  stage int; got_r float8; left_pct float8; res text; px float8; done_at timestamptz;
  strat text; side text; head text; msg text; added int; n int := 0;
BEGIN
  FOR s IN
    SELECT g.*, a.details FROM public.trading_signals g
    JOIN public.signal_analysis a ON a.signal_id = g.id
    WHERE g.symbol = 'XAUUSD' AND g.closed_at IS NULL AND g.status IN ('active', 'tp1', 'tp2')
      AND coalesce(a.details->>'strategy', '') <> 'bbr_fvg' AND g.review IN ('auto', 'approved')
    FOR UPDATE OF g SKIP LOCKED
  LOOP
    d := CASE WHEN s.direction = 'buy' THEN 1 ELSE -1 END;
    e := s.entry; risk := abs(s.entry - s.sl); sl := s.sl;
    CONTINUE WHEN risk <= 0;
    stage := 0; got_r := 0; left_pct := 1; res := NULL; px := NULL; done_at := NULL;
    evs := jsonb_build_array(jsonb_build_object('kind', 'entry', 'price', e, 'at', s.created_at));

    FOR b IN SELECT t, h, l, c, sp FROM public.market_candles
              WHERE symbol = 'XAUUSD' AND tf = 'M5' AND t >= s.created_at AND t + interval '5 minutes' <= now()
              ORDER BY t
    LOOP
      spd := greatest(coalesce(b.sp, 0), min_sp);
      -- the stop first (the original one, or the entry once TP1 is in); a buy exits on the bid, a sell on the ask
      IF (d = 1 AND b.l <= sl) OR (d = -1 AND b.h + spd >= sl) THEN
        px := sl - d * slip;
        got_r := got_r + left_pct * d * (px - e) / risk; left_pct := 0;
        res := CASE WHEN stage = 0 THEN 'stopped' ELSE 'breakeven' END;
        done_at := b.t + interval '5 minutes';
        evs := evs || jsonb_build_object('kind', res, 'price', px, 'at', done_at);
        EXIT;
      END IF;
      IF b.t > s.created_at THEN  -- on the fill candle only the stop counts
        IF stage = 0 AND ((d = 1 AND b.h >= s.tp1) OR (d = -1 AND b.l + spd <= s.tp1)) THEN
          stage := 1; got_r := got_r + p1 * d * (s.tp1 - e) / risk; left_pct := left_pct - p1;
          IF be_mode = 'tp1' THEN sl := e + d * lock_r * risk; END IF;
          evs := evs || jsonb_build_object('kind', 'tp1', 'price', s.tp1, 'at', b.t + interval '5 minutes', 'new_sl', CASE WHEN be_mode = 'tp1' THEN sl END);
        END IF;
        IF stage = 1 AND s.tp2 IS NOT NULL AND ((d = 1 AND b.h >= s.tp2) OR (d = -1 AND b.l + spd <= s.tp2)) THEN
          stage := 2;
          IF s.tp3 IS NULL THEN
            got_r := got_r + left_pct * d * (s.tp2 - e) / risk; left_pct := 0;
            res := 'tp2'; done_at := b.t + interval '5 minutes';
            evs := evs || jsonb_build_object('kind', 'tp2', 'price', s.tp2, 'at', done_at, 'final', true);
            EXIT;
          END IF;
          got_r := got_r + p2 * d * (s.tp2 - e) / risk; left_pct := left_pct - p2;
          IF be_mode = 'tp2' THEN sl := e + d * lock_r * risk; END IF;
          evs := evs || jsonb_build_object('kind', 'tp2', 'price', s.tp2, 'at', b.t + interval '5 minutes', 'new_sl', CASE WHEN be_mode = 'tp2' THEN sl END);
        END IF;
        IF stage = 2 AND s.tp3 IS NOT NULL AND ((d = 1 AND b.h >= s.tp3) OR (d = -1 AND b.l + spd <= s.tp3)) THEN
          stage := 3; got_r := got_r + left_pct * d * (s.tp3 - e) / risk; left_pct := 0;
          res := 'tp3'; done_at := b.t + interval '5 minutes';
          evs := evs || jsonb_build_object('kind', 'tp3', 'price', s.tp3, 'at', done_at);
          EXIT;
        END IF;
      END IF;
      IF b.t + interval '5 minutes' >= s.created_at + hold THEN
        px := CASE WHEN d = 1 THEN b.c ELSE b.c + spd END;
        got_r := got_r + left_pct * d * (px - e) / risk; left_pct := 0;
        res := 'closed'; done_at := b.t + interval '5 minutes';
        evs := evs || jsonb_build_object('kind', 'closed', 'price', px, 'at', done_at);
        EXIT;
      END IF;
    END LOOP;

    -- the signal row: final status and close time, or the stage reached so far
    UPDATE public.trading_signals
       SET status = CASE WHEN res IS NULL THEN (CASE stage WHEN 2 THEN 'tp2' WHEN 1 THEN 'tp1' ELSE 'active' END)
                         WHEN res IN ('tp2', 'tp3') THEN res ELSE res END,
           closed_at = CASE WHEN res IS NULL THEN NULL ELSE done_at END
     WHERE id = s.id;
    INSERT INTO private.signal_results (signal_id, outcome, r, filled_at, closed_at, data_gap)
    -- signal_results keeps the BBR + FVG tracker's outcome names: a trade that reached TP1 counts as 'tp'
    VALUES (s.id, CASE WHEN res IS NULL THEN 'open' WHEN res = 'stopped' THEN 'sl' WHEN res = 'closed' THEN 'time' ELSE 'tp' END,
            round(got_r::numeric, 3), s.created_at, done_at, false)
    ON CONFLICT (signal_id) DO UPDATE SET outcome = excluded.outcome, r = excluded.r, filled_at = excluded.filled_at,
      closed_at = excluded.closed_at, updated_at = now();

    SELECT name INTO strat FROM public.strategies WHERE key = s.details->>'strategy';
    side := upper(s.direction);
    FOR ev IN SELECT * FROM jsonb_array_elements(evs) LOOP
      INSERT INTO public.signal_updates (signal_id, kind, price, new_sl, reason, created_at, dedupe_key)
      VALUES (s.id, ev->>'kind', round((ev->>'price')::numeric, 4), round((ev->>'new_sl')::numeric, 4),
              CASE ev->>'kind' WHEN 'closed' THEN 'time limit' END, (ev->>'at')::timestamptz, s.id || ':' || (ev->>'kind'))
      ON CONFLICT (dedupe_key) DO NOTHING;
      GET DIAGNOSTICS added = ROW_COUNT;
      CONTINUE WHEN added = 0 OR ev->>'kind' = 'entry' OR NOT telegram_on OR (ev->>'at')::timestamptz < now() - interval '30 minutes';
      head := ' · XAUUSD ' || side || ' · ' || coalesce(strat, s.details->>'strategy', '');
      msg := CASE ev->>'kind'
        WHEN 'tp1' THEN '✅ TP1' || head || chr(10) || 'TP1 ' || to_char((ev->>'price')::numeric, 'FM999990.00') || ' waa la gaaray (+'
             || to_char(abs((ev->>'price')::numeric - e::numeric) / risk::numeric, 'FM990.0') || 'R). ' || round(p1 * 100) || '% xir'
             || CASE WHEN ev->>'new_sl' IS NOT NULL THEN ', SL u rar ' || to_char((ev->>'new_sl')::numeric, 'FM999990.00') || ' (entry).' ELSE '.' END
        WHEN 'tp2' THEN '✅ TP2' || head || chr(10) || 'TP2 ' || to_char((ev->>'price')::numeric, 'FM999990.00') || ' waa la gaaray (+'
             || to_char(abs((ev->>'price')::numeric - e::numeric) / risk::numeric, 'FM990.0') || 'R). '
             || CASE WHEN (ev->>'final')::boolean IS TRUE THEN 'Trade-ku wuu dhammaaday: ' || to_char(got_r, 'FMS990.00') || 'R.' ELSE round(p2 * 100) || '% kale xir.' END
        WHEN 'tp3' THEN '🏁 TP3' || head || chr(10) || 'TP3 ' || to_char((ev->>'price')::numeric, 'FM999990.00') || ' waa la gaaray. Trade-ku wuu dhammaaday: '
             || to_char(got_r, 'FMS990.00') || 'R.'
        WHEN 'stopped' THEN '❌ SL' || head || chr(10) || 'SL ' || to_char(s.sl, 'FM999990.00') || ' waa la taabtay. Trade-ku wuu xirmay: '
             || to_char(got_r, 'FMS990.00') || 'R.'
        WHEN 'breakeven' THEN '⚖️ Breakeven' || head || chr(10) || 'SL-kii entry-ga (' || to_char(e::numeric, 'FM999990.00') || ') ayaa la taabtay. Trade-ku wuu xirmay: '
             || to_char(got_r, 'FMS990.00') || 'R.'
        ELSE '⏱ Waqtigii' || head || chr(10) || 'Trade-ku wuxuu gaaray xadka waqtiga, waa la xiray ' || to_char((ev->>'price')::numeric, 'FM999990.00') || ': '
             || to_char(got_r, 'FMS990.00') || 'R.'
      END || chr(10) || private.two_zones((ev->>'at')::timestamptz);
      PERFORM net.http_post(
        url := 'https://eqfirqjocypheknktmos.supabase.co/functions/v1/machine-status',
        headers := jsonb_build_object('content-type', 'application/json',
          'x-machine-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'machine_cron_secret')),
        body := jsonb_build_object('message', msg, 'audience', 'members'));
    END LOOP;
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.track_xau_signals() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('xau-signal-tracker', '* * * * *', 'select public.track_xau_signals()');
