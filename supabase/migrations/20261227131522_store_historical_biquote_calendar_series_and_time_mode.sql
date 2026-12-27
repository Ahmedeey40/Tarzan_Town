ALTER TABLE public.news_events
  ADD COLUMN IF NOT EXISTS event_id text,
  ADD COLUMN IF NOT EXISTS time_mode text NOT NULL DEFAULT 'exact';

CREATE INDEX IF NOT EXISTS news_events_scheduled_at_idx
  ON public.news_events (scheduled_at);

CREATE INDEX IF NOT EXISTS news_events_event_id_idx
  ON public.news_events (event_id)
  WHERE event_id IS NOT NULL;
