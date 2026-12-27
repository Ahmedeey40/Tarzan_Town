-- Switch BTCUSD from Coinbase to BiQuote and publish only subscription-gated 7/7 signals.
-- Old Coinbase candles remain stored for audit but are excluded from the BTC machine/backtest candle RPC.
ALTER TABLE public.market_instruments DROP CONSTRAINT IF EXISTS market_instruments_venue_check;
ALTER TABLE public.market_instruments ADD CONSTRAINT market_instruments_venue_check
  CHECK (venue IN ('binance_spot', 'coinbase_exchange', 'biquote'));

UPDATE public.market_instruments
SET venue = 'biquote', enabled = true, updated_at = now()
WHERE symbol = 'BTCUSD' AND asset_class = 'crypto';

UPDATE public.market_instruments
SET enabled = false, updated_at = now()
WHERE asset_class = 'crypto' AND symbol <> 'BTCUSD';

ALTER TABLE public.btc_research_trades DROP CONSTRAINT IF EXISTS btc_research_trades_source_check;
ALTER TABLE public.btc_research_trades ADD CONSTRAINT btc_research_trades_source_check
  CHECK (source IN ('coinbase_exchange', 'biquote'));

CREATE OR REPLACE FUNCTION public.machine_candles(
  p_symbol text, p_tf text, p_from timestamp with time zone, p_to timestamp with time zone
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    't', COALESCE(jsonb_agg((extract(epoch from t) * 1000)::bigint ORDER BY t), '[]'::jsonb),
    'o', COALESCE(jsonb_agg(o ORDER BY t), '[]'::jsonb),
    'h', COALESCE(jsonb_agg(h ORDER BY t), '[]'::jsonb),
    'l', COALESCE(jsonb_agg(l ORDER BY t), '[]'::jsonb),
    'c', COALESCE(jsonb_agg(c ORDER BY t), '[]'::jsonb),
    'v', COALESCE(jsonb_agg(v ORDER BY t), '[]'::jsonb),
    'sp', COALESCE(jsonb_agg(sp ORDER BY t), '[]'::jsonb)
  )
  FROM public.market_candles
  WHERE symbol = p_symbol AND tf = p_tf AND t >= p_from AND t < p_to
    AND (p_symbol <> 'BTCUSD' OR source = 'biquote');
$function$;

DROP POLICY IF EXISTS trading_signals_read ON public.trading_signals;
CREATE POLICY trading_signals_read
  ON public.trading_signals
  FOR SELECT
  TO authenticated
  USING (is_admin() OR public.has_active_machine_subscription(now()));

UPDATE public.machine_settings
SET value = value || jsonb_build_object(
  'visibility', 'public',
  'customer_delivery_enabled', true,
  'member_telegram_enabled', true,
  'execution_enabled', false
), updated_at = now()
WHERE key = 'btc';

-- BiQuote rolling windows are available, but a complete 120-day archive is not verified.
-- Mark long-range backfill unavailable; never treat empty ranges as completed historical coverage.
UPDATE public.crypto_backfill_progress
SET next_start_ms = start_ms, status = 'error', candles_stored = 0,
    last_error = 'BiQuote rolling OHLC only; verified 120-day historical archive unavailable.',
    updated_at = now()
WHERE symbol = 'BTCUSD' AND tf IN ('M5', 'M15', 'H1', 'H4');
