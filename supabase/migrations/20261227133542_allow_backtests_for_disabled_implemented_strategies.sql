-- Backtesting is a research capability and must not depend on a strategy's live ON/OFF switch.
-- Only implemented XAUUSD strategies are exposed to signed-in users; crypto stays excluded.
DROP POLICY IF EXISTS strategies_enabled_read ON public.strategies;
DROP POLICY IF EXISTS strategies_backtest_read ON public.strategies;
CREATE POLICY strategies_backtest_read
  ON public.strategies
  FOR SELECT
  TO authenticated
  USING (implemented IS TRUE AND key <> 'crypto_trend');

DROP POLICY IF EXISTS backtest_jobs_user_insert ON public.backtest_jobs;
CREATE POLICY backtest_jobs_user_insert
ON public.backtest_jobs
FOR INSERT
TO authenticated
WITH CHECK (
  created_by = auth.uid()
  AND symbol = 'XAUUSD'
  AND date_from >= DATE '2017-01-19'
  AND date_to >= date_from
  AND date_to <= CURRENT_DATE
  AND strategy_keys && ARRAY['ict','smc','amd','sr','price_action','bbr_fvg','breakout']::text[]
  AND NOT EXISTS (
    SELECT 1
    FROM unnest(strategy_keys) AS selected(strategy_key)
    LEFT JOIN public.strategies AS s ON s.key = selected.strategy_key
    WHERE s.key IS NULL
       OR s.implemented IS NOT TRUE
       OR s.key = 'crypto_trend'
  )
  AND timeframes <@ ARRAY['M1','M5','M15','M30','H1','H4','D1']::text[]
  AND (NOT ('bbr_fvg' = ANY(strategy_keys)) OR timeframes = ARRAY['M5']::text[])
);
