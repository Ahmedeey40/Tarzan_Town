-- Admin pages read each machine's trade results (private.signal_results is not exposed); admins only.
CREATE OR REPLACE FUNCTION public.machine_results(p_machine text)
RETURNS TABLE (signal_id uuid, symbol text, classification text, timeframe text, outcome text, r numeric, created_at timestamptz, closed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT g.id, g.symbol, a.details->>'classification', a.details->>'timeframe', r.outcome, r.r, g.created_at, g.closed_at
  FROM public.trading_signals g
  JOIN private.signal_results r ON r.signal_id = g.id
  LEFT JOIN public.signal_analysis a ON a.signal_id = g.id
  WHERE public.is_admin() AND g.machine_key = p_machine
  ORDER BY g.created_at DESC
  LIMIT 2000
$$;
REVOKE ALL ON FUNCTION public.machine_results(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.machine_results(text) TO authenticated;
