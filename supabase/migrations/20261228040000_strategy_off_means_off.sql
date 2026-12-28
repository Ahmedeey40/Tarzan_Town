-- OFF means OFF. A strategy that Admin switches OFF gets no live signal, no entry and no backtest.
-- Live XAUUSD signals already load only enabled strategies (machine/index.ts scanLiveSignal).
-- This closes the backtest side (it replaces 20261227133542, which let OFF strategies be backtested)
-- and ties the BTC row in Strategies to the two BTC switches the scanner really reads (machine_settings.btc).

-- 1. Signed-in users only see strategies that are ON in the backtest picker.
DROP POLICY IF EXISTS strategies_backtest_read ON public.strategies;
CREATE POLICY strategies_backtest_read
  ON public.strategies
  FOR SELECT
  TO authenticated
  USING (implemented IS TRUE AND enabled IS TRUE AND key NOT IN ('crypto_trend', 'btc_setup'));

-- 2. The parts of a backtest job that are OFF right now (empty when everything is ON).
--    XAUUSD: each strategy key must exist, be implemented and be ON.
--    BTCUSD: M15 = Day Trade (btc.day_trade_enabled), M5 = Scalp (btc.scalp_enabled).
CREATE OR REPLACE FUNCTION private.backtest_off_parts(p_symbol text, p_keys text[], p_timeframes text[])
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(array_agg(part ORDER BY part), '{}'::text[])
  FROM (
    SELECT k AS part
    FROM unnest(p_keys) AS k
    LEFT JOIN public.strategies AS s ON s.key = k
    WHERE p_symbol <> 'BTCUSD'
      AND (s.key IS NULL OR s.enabled IS NOT TRUE OR s.implemented IS NOT TRUE)
    UNION ALL
    SELECT CASE tf WHEN 'M15' THEN 'btc_day_trade' ELSE 'btc_scalp' END
    FROM unnest(p_timeframes) AS tf
    LEFT JOIN public.machine_settings AS ms ON ms.key = 'btc'
    WHERE p_symbol = 'BTCUSD'
      AND tf IN ('M5', 'M15')
      AND coalesce((ms.value ->> CASE tf WHEN 'M15' THEN 'day_trade_enabled' ELSE 'scalp_enabled' END)::boolean, false) IS NOT TRUE
  ) AS off;
$$;

-- 3. Nobody, Admin included, can queue a backtest with an OFF part; a job already queued or running
--    is cancelled at its next update, and it cannot be finished as "done" afterwards.
CREATE OR REPLACE FUNCTION private.backtest_requires_on()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  off text[];
BEGIN
  IF NEW.status NOT IN ('queued', 'running', 'paused', 'done') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status IN ('done', 'failed') THEN
    RETURN NEW;
  END IF;
  off := private.backtest_off_parts(NEW.symbol, NEW.strategy_keys, NEW.timeframes);
  IF cardinality(off) = 0 THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Backtest blocked: % is OFF in Admin.', array_to_string(off, ', ')
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.status := 'cancelled';
  NEW.error := left('Stopped: ' || array_to_string(off, ', ') || ' was switched OFF in Admin.', 500);
  NEW.finished_at := coalesce(NEW.finished_at, now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS backtest_jobs_require_on ON public.backtest_jobs;
CREATE TRIGGER backtest_jobs_require_on
  BEFORE INSERT OR UPDATE ON public.backtest_jobs
  FOR EACH ROW EXECUTE FUNCTION private.backtest_requires_on();

-- 4. Switching a strategy OFF stops its queued and running backtests at once.
CREATE OR REPLACE FUNCTION private.strategy_off_stops_backtests()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.backtest_jobs
     SET status = 'cancelled',
         error = left('Stopped: ' || NEW.key || ' was switched OFF in Admin.', 500),
         finished_at = now()
   WHERE status IN ('queued', 'running', 'paused')
     AND NEW.key = ANY (strategy_keys);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS strategies_off_stops_backtests ON public.strategies;
CREATE TRIGGER strategies_off_stops_backtests
  AFTER UPDATE OF enabled ON public.strategies
  FOR EACH ROW
  WHEN (OLD.enabled IS TRUE AND NEW.enabled IS NOT TRUE)
  EXECUTE FUNCTION private.strategy_off_stops_backtests();

-- 5. BTC: the "btc_setup" row in Strategies follows the two BTC switches.
--    OFF in Strategies turns both BTC setups OFF; ON turns both ON. The BTC panel still switches each one.
CREATE OR REPLACE FUNCTION private.btc_row_to_switches()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Only a change made in Strategies is copied; a change that came from the BTC panel is not copied back.
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;
  UPDATE public.machine_settings
     SET value = value || jsonb_build_object('day_trade_enabled', NEW.enabled, 'scalp_enabled', NEW.enabled)
   WHERE key = 'btc'
     AND (value -> 'day_trade_enabled' IS DISTINCT FROM to_jsonb(NEW.enabled)
          OR value -> 'scalp_enabled' IS DISTINCT FROM to_jsonb(NEW.enabled));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS strategies_btc_switches ON public.strategies;
CREATE TRIGGER strategies_btc_switches
  AFTER UPDATE OF enabled ON public.strategies
  FOR EACH ROW
  WHEN (NEW.key = 'btc_setup' AND OLD.enabled IS DISTINCT FROM NEW.enabled)
  EXECUTE FUNCTION private.btc_row_to_switches();

CREATE OR REPLACE FUNCTION private.btc_switches_to_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  is_on boolean := coalesce((NEW.value ->> 'day_trade_enabled')::boolean, false)
                OR coalesce((NEW.value ->> 'scalp_enabled')::boolean, false);
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NULL;
  END IF;
  UPDATE public.strategies
     SET enabled = is_on
   WHERE key = 'btc_setup'
     AND enabled IS DISTINCT FROM is_on;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS machine_settings_btc_row ON public.machine_settings;
CREATE TRIGGER machine_settings_btc_row
  AFTER INSERT OR UPDATE OF value ON public.machine_settings
  FOR EACH ROW
  WHEN (NEW.key = 'btc')
  EXECUTE FUNCTION private.btc_switches_to_row();

-- The BTC setups are built and live (machine v40), so the row says so, shows the real ON/OFF
-- and describes the current 7 + 7 rules instead of the retired EMA20/EMA50 trend strategy.
UPDATE public.strategies
   SET implemented = true,
       enabled = coalesce((SELECT coalesce((value ->> 'day_trade_enabled')::boolean, false)
                              OR coalesce((value ->> 'scalp_enabled')::boolean, false)
                         FROM public.machine_settings WHERE key = 'btc'), false),
       description = jsonb_build_object(
         'so', 'BTCUSD (BiQuote) 24/7. Day Trade: M15 entry, H1 setup, H4 context, 7 shuruud. Scalp: M5 entry, M15 setup, H1 context, 7 shuruud. Labaduba waa kala madax-bannaan yihiin; mid kasta waxaa laga shidaa ama laga damiyaa BTC panel-ka.',
         'en', 'BTCUSD (BiQuote) 24/7. Day Trade: M15 entry, H1 setup, H4 context, 7 checks. Scalp: M5 entry, M15 setup, H1 context, 7 checks. The two run independently; each is switched in the BTC panel.',
         'ar', 'BTCUSD (BiQuote) على مدار الساعة. التداول اليومي: دخول M15، إعداد H1، سياق H4، 7 شروط. السكالب: دخول M5، إعداد M15، سياق H1، 7 شروط. يعمل كل منهما بشكل مستقل، ويُشغَّل كل منهما من لوحة BTC.'
       )
 WHERE key = 'btc_setup';

REVOKE ALL ON FUNCTION private.backtest_off_parts(text, text[], text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.backtest_requires_on() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.strategy_off_stops_backtests() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.btc_row_to_switches() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.btc_switches_to_row() FROM PUBLIC;
