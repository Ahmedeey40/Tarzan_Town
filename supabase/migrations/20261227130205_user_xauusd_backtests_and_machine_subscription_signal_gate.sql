CREATE OR REPLACE FUNCTION public.has_active_machine_subscription(p_at timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.subscriptions AS s
    JOIN public.machine_plans AS mp ON mp.id = s.plan_id
    JOIN public.products AS p ON p.id = mp.product_id
    WHERE s.user_id = auth.uid()
      AND s.status = 'active'
      AND s.starts_at <= p_at
      AND s.ends_at > p_at
      AND p.kind = 'machine'
  );
$function$;

REVOKE ALL ON FUNCTION public.has_active_machine_subscription(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_active_machine_subscription(timestamptz) TO authenticated;

DROP POLICY IF EXISTS strategies_enabled_read ON public.strategies;
CREATE POLICY strategies_enabled_read
  ON public.strategies
  FOR SELECT
  TO authenticated
  USING (enabled IS TRUE AND implemented IS TRUE);

DROP POLICY IF EXISTS backtest_jobs_user_select ON public.backtest_jobs;
CREATE POLICY backtest_jobs_user_select
  ON public.backtest_jobs
  FOR SELECT
  TO authenticated
  USING (created_by = auth.uid() AND symbol = 'XAUUSD');

DROP POLICY IF EXISTS backtest_jobs_user_insert ON public.backtest_jobs;
CREATE POLICY backtest_jobs_user_insert
  ON public.backtest_jobs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND symbol = 'XAUUSD'
    AND strategy_keys && ARRAY['ict','smc','amd','sr','price_action','bbr_fvg']::text[]
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(strategy_keys) AS selected(strategy_key)
      LEFT JOIN public.strategies AS s ON s.key = selected.strategy_key
      WHERE s.key IS NULL
         OR s.enabled IS NOT TRUE
         OR s.implemented IS NOT TRUE
         OR s.key = 'crypto_trend'
    )
    AND timeframes <@ ARRAY['M1','M5','M15','M30','H1','H4','D1']::text[]
    AND (NOT ('bbr_fvg' = ANY(strategy_keys)) OR 'M5' = ANY(timeframes))
  );

DROP POLICY IF EXISTS backtest_results_user_select ON public.backtest_results;
CREATE POLICY backtest_results_user_select
  ON public.backtest_results
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.backtest_jobs AS j
      WHERE j.id = backtest_results.job_id
        AND j.created_by = auth.uid()
        AND j.symbol = 'XAUUSD'
    )
  );

DROP POLICY IF EXISTS backtest_trades_user_select ON public.backtest_trades;
CREATE POLICY backtest_trades_user_select
  ON public.backtest_trades
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.backtest_jobs AS j
      WHERE j.id = backtest_trades.job_id
        AND j.created_by = auth.uid()
        AND j.symbol = 'XAUUSD'
    )
  );

DROP POLICY IF EXISTS trading_signals_read ON public.trading_signals;
CREATE POLICY trading_signals_read
  ON public.trading_signals
  FOR SELECT
  TO authenticated
  USING (
    is_admin()
    OR public.has_active_machine_subscription(created_at)
  );
