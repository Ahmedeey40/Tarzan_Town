-- Register the already-implemented Breakout + Retest strategy and make it available to
-- user backtests once an administrator enables it. Prevent unimplemented strategies
-- from being switched on and expand the free XAUUSD backtest RLS allowlist.
INSERT INTO public.strategies
  (key, name, family, description, enabled, implemented, current_version, sort)
VALUES
  ('breakout', 'Breakout + Retest', 'breakout',
   '{"en":"Momentum breakout, first retest and confirmation at a prior level.","so":"Jebinta heer muhiim ah, retest-ka koowaad iyo xaqiijin."}'::jsonb,
   false, true, 1, 8)
ON CONFLICT (key) DO UPDATE
SET name = EXCLUDED.name,
    family = EXCLUDED.family,
    description = EXCLUDED.description,
    implemented = true,
    sort = EXCLUDED.sort,
    updated_at = now();

INSERT INTO public.strategy_versions (strategy_id, version, params, notes)
SELECT id, 1,
       '{"break_lookback":12,"break_body_atr":0.8,"tol_atr":0.15,"sl_buffer_atr":0.1}'::jsonb,
       'Engine implementation: momentum close beyond a prior level, first retest, then confirmation.'
FROM public.strategies
WHERE key = 'breakout'
ON CONFLICT (strategy_id, version) DO NOTHING;

-- SMT needs DXY data and is not implemented. Do not leave a misleading ON switch.
UPDATE public.strategies
SET enabled = false, updated_at = now()
WHERE key = 'smt' AND implemented IS NOT TRUE;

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
       OR s.enabled IS NOT TRUE
       OR s.implemented IS NOT TRUE
       OR s.key = 'crypto_trend'
  )
  AND timeframes <@ ARRAY['M1','M5','M15','M30','H1','H4','D1']::text[]
  AND (NOT ('bbr_fvg' = ANY(strategy_keys)) OR timeframes = ARRAY['M5']::text[])
);
