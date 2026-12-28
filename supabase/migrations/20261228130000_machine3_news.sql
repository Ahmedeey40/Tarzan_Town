-- Machine 3 (2026-12-28): TARZAN TOWN — NEWS TRADING MACHINE V1, a separate product. It starts in research / admin-only
-- mode: it monitors the calendar, writes a pre-news assessment about 10 minutes before each important USD release and a
-- post-news assessment once the actual figure is out, and sends no signal until a version passes validation and the
-- admin turns customer signals on. Its records are its own (news_assessments, machine_key 'news').

INSERT INTO public.products (slug, kind, name, summary, tags, currency, published, sort)
VALUES ('news-machine', 'machine',
  '{"so": "Mashiinka 3 · News Trading (V1)", "en": "Machine 3 · News Trading (V1)", "ar": "الآلة 3 · تداول الأخبار (V1)"}'::jsonb,
  '{"so": "Mashiin gooni ah oo la socda wararka dhaqaalaha (CPI, NFP, FOMC, PCE, GDP) iyo saameyntooda XAUUSD iyo BTCUSD. Wuxuu bixiyaa signal kaliya marka xeerkiisu ka gudbo tijaabada.", "en": "A separate machine that follows economic releases (CPI, NFP, FOMC, PCE, GDP) and their effect on XAUUSD and BTCUSD. It sends signals only once its rules pass testing.", "ar": "آلة مستقلة تتابع البيانات الاقتصادية وأثرها على الذهب والبيتكوين."}'::jsonb,
  ARRAY['XAUUSD', 'BTCUSD', 'News', 'Fundamentals'], 'USD', false, 2)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.machines (key, product_id, name, strategy_key, strategy_version, validation_status, validation, switches, sort)
SELECT 'news', p.id,
  '{"so": "Mashiinka 3 · News Trading (V1)", "en": "Machine 3 · News Trading (V1)", "ar": "الآلة 3 · تداول الأخبار (V1)"}'::jsonb,
  'news_reaction', 'NEWS-0', 'research',
  jsonb_build_object('rules', 'docs/machine/strategy-news.md', 'data',
    'Free data only: official release times (BLS, BEA, Federal Reserve), BiQuote / Forex Factory calendar values going forward, own XAUUSD and BTCUSD candles. Historical consensus forecasts are licensed data and are not used.',
    'attempts', jsonb_build_array(
      jsonb_build_object('version', 'NEWS-1', 'result', 'rejected', 'reason', 'Post-news reaction (NFP, CPI, FOMC 2017-2026, official times). Continuation of a strong first 15 minutes: XAUUSD train -17.8R (PF 0.65), validation -10.8R (PF 0.54), out-of-sample -5.5R (PF 0.80). Break of the reaction range was worse in train (-33.4R). BTCUSD -3.7R overall.'))),
  '{"master": false, "xauusd": true, "btcusd": true, "monitoring": true, "backtesting": false, "forward": true, "customer": false}'::jsonb, 3
FROM public.products p WHERE p.slug = 'news-machine'
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.news_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_key text NOT NULL DEFAULT 'news',
  event_key text NOT NULL,
  news_event_id uuid REFERENCES public.news_events(id) ON DELETE SET NULL,
  event_name text NOT NULL,
  country text NOT NULL,
  tier smallint NOT NULL CHECK (tier BETWEEN 1 AND 3),
  scheduled_at timestamptz NOT NULL,
  phase text NOT NULL CHECK (phase IN ('pre', 'post')),
  symbol text NOT NULL CHECK (symbol IN ('XAUUSD', 'BTCUSD')),
  decision text NOT NULL CHECK (decision IN ('no_trade', 'watch', 'signal')),
  direction text CHECK (direction IN ('buy', 'sell')),
  forecast text, previous text, revised_previous text, actual text,
  surprise numeric,
  -- price facts measured at the time of the assessment only (never later data)
  market jsonb NOT NULL DEFAULT '{}'::jsonb,
  reasons text[] NOT NULL DEFAULT '{}',
  strategy_version text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_key, phase, symbol)
);
CREATE INDEX IF NOT EXISTS news_assessments_time_idx ON public.news_assessments (scheduled_at DESC);
ALTER TABLE public.news_assessments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS news_assessments_admin ON public.news_assessments;
CREATE POLICY news_assessments_admin ON public.news_assessments FOR SELECT USING (public.is_admin());
