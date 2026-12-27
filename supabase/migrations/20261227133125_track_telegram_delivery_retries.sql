ALTER TABLE public.telegram_deliveries
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz NOT NULL DEFAULT now();

UPDATE public.telegram_deliveries
SET attempt_count = 1,
    last_attempt_at = COALESCE(last_attempt_at, created_at)
WHERE attempt_count IS NULL OR last_attempt_at IS NULL;

CREATE INDEX IF NOT EXISTS telegram_deliveries_failed_retry_idx
  ON public.telegram_deliveries (last_attempt_at, signal_id)
  WHERE status = 'failed' AND signal_id IS NOT NULL;
