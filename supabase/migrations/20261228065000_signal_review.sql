-- Shaki-admin: a doubtful signal waits for an admin's ✅ Haa, dir / ❌ Maya before anybody receives it.
-- auto: sent by itself (every signal until now). pending: waiting for an admin. approved / rejected: decided.
-- expired: nobody answered in time, so it was not sent.
ALTER TABLE public.trading_signals
  ADD COLUMN IF NOT EXISTS review text NOT NULL DEFAULT 'auto',
  ADD COLUMN IF NOT EXISTS review_reason text,
  ADD COLUMN IF NOT EXISTS review_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

ALTER TABLE public.trading_signals DROP CONSTRAINT IF EXISTS trading_signals_review_check;
ALTER TABLE public.trading_signals ADD CONSTRAINT trading_signals_review_check
  CHECK (review IN ('auto', 'pending', 'approved', 'rejected', 'expired'));

-- Members never see a signal the admins have not let through.
DROP POLICY IF EXISTS trading_signals_read ON public.trading_signals;
CREATE POLICY trading_signals_read
  ON public.trading_signals
  FOR SELECT
  TO authenticated
  USING (is_admin() OR (has_active_machine_subscription(now()) AND review IN ('auto', 'approved')));

-- Unanswered doubtful signals expire: they are not sent and leave the active list.
CREATE OR REPLACE FUNCTION private.expire_signal_reviews()
RETURNS integer
LANGUAGE sql
SET search_path = ''
AS $$
  WITH done AS (
    UPDATE public.trading_signals
       SET review = 'expired', status = 'invalidated', closed_at = coalesce(closed_at, now())
     WHERE review = 'pending' AND review_expires_at < now()
    RETURNING 1
  )
  SELECT count(*)::int FROM done;
$$;
REVOKE ALL ON FUNCTION private.expire_signal_reviews() FROM PUBLIC;

SELECT cron.schedule('signal-review-expiry', '* * * * *', 'select private.expire_signal_reviews()');
