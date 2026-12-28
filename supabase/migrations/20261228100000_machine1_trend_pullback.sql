-- Machine 1 rebuild (2026-12-28): Trend Pullback (TP-1) replaces every old strategy.
-- History stays: old strategy rows, versions, signals, results and backtests are kept; the old strategies are only marked
-- not implemented / off so nothing can select or run them. Machines become separate products (Machine 2 follows).

-- 1. Machines: one row per machine, each tied to its own product (sold separately).
CREATE TABLE IF NOT EXISTS public.machines (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]{2,30}$'),
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  name jsonb NOT NULL,
  strategy_key text NOT NULL,
  strategy_version text NOT NULL,
  -- research: rules being researched; validating: tests running; validated: passed, may send signals; failed: rejected
  validation_status text NOT NULL DEFAULT 'research' CHECK (validation_status IN ('research', 'validating', 'validated', 'failed')),
  validation jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.machines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS machines_admin ON public.machines;
CREATE POLICY machines_admin ON public.machines FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

INSERT INTO public.machines (key, product_id, name, strategy_key, strategy_version, validation_status, validation, sort)
SELECT 'trend', p.id,
  '{"so": "Mashiinka 1 · Trend Pullback", "en": "Machine 1 · Trend Pullback", "ar": "الآلة 1 · Trend Pullback"}'::jsonb,
  'trend_pullback', 'TP-1', 'validated',
  jsonb_build_object(
    'tested_at', '2026-12-28',
    'xauusd', jsonb_build_object('period', '2017-01-19 to 2026-10-31', 'data', 'production market_candles (AlgoSpecial + BiQuote)',
      'scalp_m30_2r', jsonb_build_object('trades', 457, 'win_rate', 40.0, 'profit_factor', 1.15, 'total_r', 39.8, 'max_drawdown_r', 19.3),
      'normal_h1_3r', jsonb_build_object('trades', 320, 'win_rate', 37.2, 'profit_factor', 1.39, 'total_r', 74.1, 'max_drawdown_r', 10.2)),
    'btcusd', jsonb_build_object('period', '2021-03-01 to 2026-12-26', 'data', 'Bitstamp 1-minute trades aggregated',
      'normal_h1_4r', jsonb_build_object('trades', 223, 'win_rate', 26.5, 'profit_factor', 1.17, 'total_r', 27.7, 'max_drawdown_r', 21.1)),
    'robustness', '20 of 20 parameter sets positive for XAUUSD NORMAL; double costs still positive; every trade re-checked by an independent audit (0 mismatches)',
    'caveat', 'The 2024-2026 results were seen during research: forward results are the real out-of-sample test.'),
  1
FROM public.products p WHERE p.slug = 'xauusd-machine'
ON CONFLICT (key) DO NOTHING;

-- 2. Signals belong to a machine (all existing signals came from Machine 1).
ALTER TABLE public.trading_signals ADD COLUMN IF NOT EXISTS machine_key text NOT NULL DEFAULT 'trend';
CREATE INDEX IF NOT EXISTS trading_signals_machine_idx ON public.trading_signals (machine_key, created_at DESC);

-- 3. Strategy catalogue: Trend Pullback in, every old strategy out (rows kept for history).
INSERT INTO public.strategies (key, name, family, description, enabled, implemented, current_version, sort)
VALUES ('trend_pullback', 'Trend Pullback', 'trend',
  '{"so": "D1 iyo H4 trend isku jiho ah, pullback ilaa EMA20, xirasho ka gudubta 3-dii candle ee hore; hal target (SCALP M30 2R, NORMAL H1 3R, BTC 4R).", "en": "D1 and H4 trend agree, pullback to the EMA20, close beyond the last 3 candles; one target (SCALP M30 2R, NORMAL H1 3R, BTC 4R)."}'::jsonb,
  true, true, 1, 1)
ON CONFLICT (key) DO UPDATE SET enabled = true, implemented = true, updated_at = now();
INSERT INTO public.strategy_versions (strategy_id, version, params, notes)
SELECT id, 1, '{"look": 10, "brk": 3, "sl_buffer_atr": 0.1, "rr_scalp": 2, "rr_normal": 3}'::jsonb, 'TP-1, validated 2026-12-28'
FROM public.strategies WHERE key = 'trend_pullback'
ON CONFLICT (strategy_id, version) DO NOTHING;
UPDATE public.strategies SET enabled = false, implemented = false, updated_at = now()
WHERE key IN ('ict', 'smc', 'amd', 'sr', 'price_action', 'technical', 'breakout', 'bbr_fvg', 'btc_setup', 'news', 'smt', 'crypto_trend');

-- 4. Simple switches for Machine 1; BTCUSD has no SCALP (no edge found).
UPDATE public.machine_settings SET value = value || '{"xauusd": true, "scalp": true, "normal": true}'::jsonb WHERE key = 'controls';
UPDATE public.machine_settings SET value = value || '{"scalp_enabled": false}'::jsonb WHERE key = 'btc';

-- 5. The BBR + FVG tracker has nothing left to follow.
SELECT cron.unschedule('signal-tracker') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'signal-tracker');

-- 6. One tracker for every live signal: XAUUSD (all but the retired BBR + FVG) and BTCUSD Trend Pullback.
--    A signal with no TP2 has one target: everything closes there. Time limit per timeframe (stored max_hold_hours, else
--    24 h); XAUUSD trades close at the weekly close (Friday 17:00 New York), as in the backtests. BTCUSD costs: spread
--    0.04% of price, $5 slippage; its Telegram updates follow the BTCUSD subscription delivery switches.
CREATE OR REPLACE FUNCTION public.track_xau_signals()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  tr jsonb := coalesce((SELECT value FROM public.machine_settings WHERE key = 'trade'), '{}'::jsonb);
  ctl jsonb := coalesce((SELECT value FROM public.machine_settings WHERE key = 'controls'), '{}'::jsonb);
  bt jsonb := coalesce((SELECT value FROM public.machine_settings WHERE key = 'btc'), '{}'::jsonb);
  min_sp float8 := coalesce((tr->>'min_spread')::float8, 0.15);
  xau_slip float8 := coalesce((tr->>'slippage')::float8, 0.03);
  p1 float8 := coalesce((tr->>'tp1_close_pct')::float8, 33) / 100;
  p2 float8 := coalesce((tr->>'tp2_close_pct')::float8, 33) / 100;
  be_mode text := coalesce(tr->>'breakeven', 'tp1');
  lock_r float8 := coalesce((tr->>'breakeven_lock_r')::float8, 0);
  telegram_on boolean := coalesce((ctl->>'master')::boolean AND (ctl->>'telegram')::boolean, false);
  btc_telegram boolean := coalesce(bt->>'visibility' = 'public' AND (bt->>'customer_delivery_enabled')::boolean AND (bt->>'member_telegram_enabled')::boolean, false);
  s record; b record; ev jsonb; evs jsonb;
  d int; e float8; risk float8; sl float8; spd float8; slip float8; hold interval; btc boolean; single boolean; share1 float8;
  ny timestamp; stage int; got_r float8; left_pct float8; res text; px float8; done_at timestamptz;
  strat text; side text; head text; msg text; added int; n int := 0;
BEGIN
  FOR s IN
    SELECT g.*, a.details FROM public.trading_signals g
    JOIN public.signal_analysis a ON a.signal_id = g.id
    WHERE g.closed_at IS NULL AND g.status IN ('active', 'tp1', 'tp2') AND g.review IN ('auto', 'approved')
      AND ((g.symbol = 'XAUUSD' AND coalesce(a.details->>'strategy', '') <> 'bbr_fvg')
        OR (g.symbol = 'BTCUSD' AND a.details->>'strategy' = 'trend_pullback'))
    FOR UPDATE OF g SKIP LOCKED
  LOOP
    btc := s.symbol = 'BTCUSD';
    single := s.tp2 IS NULL;
    share1 := CASE WHEN single THEN 1 ELSE p1 END;
    slip := CASE WHEN btc THEN 5 ELSE xau_slip END;
    hold := make_interval(hours => coalesce((s.details->>'max_hold_hours')::int, coalesce((tr->>'max_hold_intraday_hours')::int, 24)));
    d := CASE WHEN s.direction = 'buy' THEN 1 ELSE -1 END;
    e := s.entry; risk := abs(s.entry - s.sl); sl := s.sl;
    CONTINUE WHEN risk <= 0;
    stage := 0; got_r := 0; left_pct := 1; res := NULL; px := NULL; done_at := NULL;
    evs := jsonb_build_array(jsonb_build_object('kind', 'entry', 'price', e, 'at', s.created_at));

    FOR b IN SELECT t, h, l, c, sp FROM public.market_candles
              WHERE symbol = s.symbol AND tf = 'M5' AND t >= s.created_at AND t + interval '5 minutes' <= now()
              ORDER BY t
    LOOP
      spd := CASE WHEN btc THEN 0.0004 * b.c ELSE greatest(coalesce(b.sp, 0), min_sp) END;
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
          stage := 1; got_r := got_r + share1 * d * (s.tp1 - e) / risk; left_pct := left_pct - share1;
          IF single THEN
            res := 'tp1'; done_at := b.t + interval '5 minutes';
            evs := evs || jsonb_build_object('kind', 'tp1', 'price', s.tp1, 'at', done_at, 'final', true);
            EXIT;
          END IF;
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
      ny := (b.t + interval '5 minutes') AT TIME ZONE 'America/New_York';
      IF b.t + interval '5 minutes' >= s.created_at + hold
         OR (NOT btc AND extract(isodow FROM ny) = 5 AND ny::time >= time '16:45') THEN
        px := CASE WHEN d = 1 THEN b.c ELSE b.c + spd END;
        got_r := got_r + left_pct * d * (px - e) / risk; left_pct := 0;
        res := 'closed'; done_at := b.t + interval '5 minutes';
        evs := evs || jsonb_build_object('kind', 'closed', 'price', px, 'at', done_at);
        EXIT;
      END IF;
    END LOOP;

    UPDATE public.trading_signals
       SET status = CASE WHEN res IS NULL THEN (CASE stage WHEN 2 THEN 'tp2' WHEN 1 THEN 'tp1' ELSE 'active' END) ELSE res END,
           closed_at = CASE WHEN res IS NULL THEN NULL ELSE done_at END
     WHERE id = s.id;
    -- signal_results keeps the BBR + FVG tracker's outcome names: a trade that reached TP1 counts as 'tp'
    INSERT INTO private.signal_results (signal_id, outcome, r, filled_at, closed_at, data_gap)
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
      CONTINUE WHEN added = 0 OR ev->>'kind' = 'entry' OR NOT telegram_on OR (btc AND NOT btc_telegram)
        OR (ev->>'at')::timestamptz < now() - interval '30 minutes';
      head := ' · ' || s.symbol || ' ' || side || ' · ' || coalesce(strat, s.details->>'strategy', '')
        || CASE WHEN s.details ? 'classification' THEN ' · ' || (s.details->>'classification') ELSE '' END;
      msg := CASE
        WHEN ev->>'kind' = 'tp1' AND single THEN '🎯 TP' || head || chr(10) || 'TP ' || to_char((ev->>'price')::numeric, 'FM9999990.00')
             || ' waa la gaaray. Trade-ku wuu dhammaaday: ' || to_char(got_r, 'FMS990.00') || 'R.'
        WHEN ev->>'kind' = 'tp1' THEN '✅ TP1' || head || chr(10) || 'TP1 ' || to_char((ev->>'price')::numeric, 'FM9999990.00') || ' waa la gaaray (+'
             || to_char(abs((ev->>'price')::numeric - e::numeric) / risk::numeric, 'FM990.0') || 'R). ' || round(p1 * 100) || '% xir'
             || CASE WHEN ev->>'new_sl' IS NOT NULL THEN ', SL u rar ' || to_char((ev->>'new_sl')::numeric, 'FM9999990.00') || ' (entry).' ELSE '.' END
        WHEN ev->>'kind' = 'tp2' THEN '✅ TP2' || head || chr(10) || 'TP2 ' || to_char((ev->>'price')::numeric, 'FM9999990.00') || ' waa la gaaray (+'
             || to_char(abs((ev->>'price')::numeric - e::numeric) / risk::numeric, 'FM990.0') || 'R). '
             || CASE WHEN (ev->>'final')::boolean IS TRUE THEN 'Trade-ku wuu dhammaaday: ' || to_char(got_r, 'FMS990.00') || 'R.' ELSE round(p2 * 100) || '% kale xir.' END
        WHEN ev->>'kind' = 'tp3' THEN '🏁 TP3' || head || chr(10) || 'TP3 ' || to_char((ev->>'price')::numeric, 'FM9999990.00') || ' waa la gaaray. Trade-ku wuu dhammaaday: '
             || to_char(got_r, 'FMS990.00') || 'R.'
        WHEN ev->>'kind' = 'stopped' THEN '❌ SL' || head || chr(10) || 'SL ' || to_char(s.sl, 'FM9999990.00') || ' waa la taabtay. Trade-ku wuu xirmay: '
             || to_char(got_r, 'FMS990.00') || 'R.'
        WHEN ev->>'kind' = 'breakeven' THEN '⚖️ Breakeven' || head || chr(10) || 'SL-kii entry-ga (' || to_char(e::numeric, 'FM9999990.00') || ') ayaa la taabtay. Trade-ku wuu xirmay: '
             || to_char(got_r, 'FMS990.00') || 'R.'
        ELSE '⏱ Waqtigii' || head || chr(10) || 'Trade-ku wuxuu gaaray xadka waqtiga ama xiritaanka toddobaadka, waa la xiray '
             || to_char((ev->>'price')::numeric, 'FM9999990.00') || ': ' || to_char(got_r, 'FMS990.00') || 'R.'
      END || chr(10) || private.two_zones((ev->>'at')::timestamptz);
      PERFORM net.http_post(
        url := 'https://eqfirqjocypheknktmos.supabase.co/functions/v1/machine-status',
        headers := jsonb_build_object('content-type', 'application/json',
          'x-machine-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'machine_cron_secret')),
        body := jsonb_build_object('message', msg, 'audience', 'members', 'machine', s.machine_key));
    END LOOP;
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.track_xau_signals() FROM PUBLIC, anon, authenticated;
