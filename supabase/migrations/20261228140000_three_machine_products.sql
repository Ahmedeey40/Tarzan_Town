-- Three machine products for sale (2026-12-28): images, three plans each (5 / 30 / 90 days, monthly = product price),
-- per-machine access (a member sees and receives only the machines they bought), Machine 2 as an admin-only forward
-- test of SMC-HTF-1 SCALP, Machine 3 news notices, members' own time zone, reviews per machine, no member backtests,
-- and ZENVO in the websites section.

-- 1. Members' time zone (saved from the browser at sign-in) and reviews per machine.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS timezone text;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_timezone_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_timezone_check CHECK (timezone IS NULL OR timezone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$');
ALTER TABLE public.testimonials ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.products(id) ON DELETE SET NULL;

-- 2. Products: cover images, published.
UPDATE public.products SET image_url = '/products/machine-1.jpg', published = true, sort = 1, updated_at = now() WHERE slug = 'xauusd-machine';
UPDATE public.products SET image_url = '/products/machine-2.jpg', published = true, sort = 2, updated_at = now() WHERE slug = 'structure-machine';
UPDATE public.products SET image_url = '/products/machine-3.jpg', published = true, sort = 3, updated_at = now(),
  tags = ARRAY['XAUUSD', 'News', 'Fundamentals'] WHERE slug = 'news-machine';

-- 3. Plans: 5 days (about 20% of the month), 30 days (= the product price), 90 days (about 2.5 months); three points each.
WITH spec(slug, first_so, first_en, first_ar, second_so, second_en, second_ar, p5, p30, p90) AS (VALUES
  ('xauusd-machine',
   'Signals XAUUSD (Scalp M30 2R, Day H1 3R) iyo BTCUSD Day 4R, Telegram 24/7',
   'XAUUSD (Scalp M30 2R, Day H1 3R) and BTCUSD Day 4R signals on Telegram 24/7',
   'إشارات XAUUSD (سكالب M30 2R، يومي H1 3R) وBTCUSD يومي 4R على تيليجرام 24/7',
   'Entry, SL iyo TP signal kasta; fariin marka TP (hambalyo) ama SL (niyad dhis) dhaco',
   'Entry, SL and TP in every signal; a note when TP (congratulations) or SL (encouragement) is hit',
   'دخول ووقف وهدف في كل إشارة؛ رسالة عند بلوغ الهدف (تهنئة) أو الوقف (تشجيع)',
   10, 49.99, 125),
  ('structure-machine',
   'Signals XAUUSD SMC: 4H zone, liquidity sweep, CHoCH, Scalp 2R',
   'XAUUSD SMC signals: 4H zone, liquidity sweep, CHoCH, Scalp 2R',
   'إشارات SMC على XAUUSD: منطقة 4H، سحب السيولة، CHoCH، سكالب 2R',
   'Entry, SL iyo TP signal kasta, sababta setup-ka, iyo fariin marka TP ama SL dhaco',
   'Entry, SL and TP in every signal, the setup''s reason, and a note when TP or SL is hit',
   'دخول ووقف وهدف في كل إشارة مع سبب الإعداد، ورسالة عند بلوغ الهدف أو الوقف',
   7, 34.99, 87),
  ('news-machine',
   'Digniinta wararka maalin kasta (London) iyo fariin 10 daqiiqo kahor CPI, NFP, FOMC',
   'Daily news warning at the London open and a notice 10 minutes before CPI, NFP and FOMC',
   'تنبيه يومي بالأخبار عند افتتاح لندن وتنبيه قبل 10 دقائق من CPI وNFP وFOMC',
   'Taariikhda falcelinta dahabka ee news kasta iyo xaaladda suuqa',
   'Gold''s past reaction to each release and the market''s state',
   'رد فعل الذهب السابق على كل خبر وحالة السوق',
   16, 79.99, 199)
), durations(days, sort, name_so, name_en, name_ar) AS (VALUES
  (5, 1, '5 Maalmood', '5 days', '5 أيام'),
  (30, 2, 'Bishii (30 maalmood)', 'Monthly (30 days)', 'شهري (30 يوماً)'),
  (90, 3, '3 Bilood (90 maalmood)', '3 months (90 days)', '3 أشهر (90 يوماً)')
), rows AS (
  SELECT p.id AS product_id, d.days, d.sort,
    jsonb_build_object('so', d.name_so, 'en', d.name_en, 'ar', d.name_ar) AS name,
    jsonb_build_object(
      'so', '- ' || s.first_so || E'\n- ' || s.second_so || E'\n- ' || d.days || ' maalmood oo isticmaal ah; natiijooyinka iyo maalmaha hadhay waxay ku jiraan dashboard-kaaga',
      'en', '- ' || s.first_en || E'\n- ' || s.second_en || E'\n- ' || d.days || ' days of access; results and days left in your dashboard',
      'ar', '- ' || s.first_ar || E'\n- ' || s.second_ar || E'\n- ' || d.days || ' يوماً من الوصول؛ النتائج والأيام المتبقية في لوحتك') AS description,
    CASE d.days WHEN 5 THEN s.p5 WHEN 30 THEN s.p30 ELSE s.p90 END::numeric AS price
  FROM spec s JOIN public.products p ON p.slug = s.slug CROSS JOIN durations d
)
INSERT INTO public.machine_plans (product_id, name, description, price, currency, duration_days, published, sort)
SELECT r.product_id, r.name, r.description, r.price, 'USD', r.days, true, r.sort FROM rows r
WHERE NOT EXISTS (SELECT 1 FROM public.machine_plans x WHERE x.product_id = r.product_id AND x.duration_days = r.days);
-- The old monthly Machine 1 plan (three targets) becomes the new monthly plan: one target, monthly = product price.
UPDATE public.machine_plans mp SET
  name = jsonb_build_object('so', 'Bishii (30 maalmood)', 'en', 'Monthly (30 days)', 'ar', 'شهري (30 يوماً)'),
  description = jsonb_build_object(
    'so', E'- Signals XAUUSD (Scalp M30 2R, Day H1 3R) iyo BTCUSD Day 4R, Telegram 24/7\n- Entry, SL iyo TP signal kasta; fariin marka TP (hambalyo) ama SL (niyad dhis) dhaco\n- 30 maalmood oo isticmaal ah; natiijooyinka iyo maalmaha hadhay waxay ku jiraan dashboard-kaaga',
    'en', E'- XAUUSD (Scalp M30 2R, Day H1 3R) and BTCUSD Day 4R signals on Telegram 24/7\n- Entry, SL and TP in every signal; a note when TP (congratulations) or SL (encouragement) is hit\n- 30 days of access; results and days left in your dashboard',
    'ar', E'- إشارات XAUUSD (سكالب M30 2R، يومي H1 3R) وBTCUSD يومي 4R على تيليجرام 24/7\n- دخول ووقف وهدف في كل إشارة؛ رسالة عند بلوغ الهدف (تهنئة) أو الوقف (تشجيع)\n- 30 يوماً من الوصول؛ النتائج والأيام المتبقية في لوحتك'),
  price = 49.99, published = true, sort = 2
FROM public.products p WHERE p.id = mp.product_id AND p.slug = 'xauusd-machine' AND mp.duration_days = 30;

-- 4. Machines: what is live, what customers may get, and the public evidence shown before buying.
UPDATE public.machines SET validation = validation || jsonb_build_object(
  'live_since', '2026-12-28T11:28:00Z',
  'public', jsonb_build_object('stage', 'validated', 'items', jsonb_build_array(
    jsonb_build_object('label', 'XAUUSD Day H1 3R', 'period', '2017-2026', 'trades', 320, 'win_rate', 37.2, 'profit_factor', 1.39, 'total_r', 74.1, 'max_drawdown_r', 10.2),
    jsonb_build_object('label', 'XAUUSD Scalp M30 2R', 'period', '2017-2026', 'trades', 457, 'win_rate', 40.0, 'profit_factor', 1.15, 'total_r', 39.8, 'max_drawdown_r', 19.3),
    jsonb_build_object('label', 'BTCUSD Day H1 4R', 'period', '2021-2026', 'trades', 223, 'win_rate', 26.5, 'profit_factor', 1.17, 'total_r', 27.7, 'max_drawdown_r', 21.1)))),
  updated_at = now()
WHERE key = 'trend';
UPDATE public.machines SET strategy_key = 'smc_htf', strategy_version = 'SMC-HTF-1', validation_status = 'validating',
  switches = switches || '{"master": true, "xauusd": true, "scalp": true, "normal": false, "telegram": true, "customer": false}'::jsonb,
  validation = validation || jsonb_build_object(
    'live_since', '2026-12-28T13:00:00Z',
    'forward_test', jsonb_build_object('mode', 'admin_only', 'from', '2026-12-28', 'until', '2027-01-11', 'stream', 'XAUUSD SCALP M5 2R'),
    'public', jsonb_build_object('stage', 'forward_test', 'until', '2027-01-11', 'items', jsonb_build_array(
      jsonb_build_object('label', 'XAUUSD Scalp M5 2R (out-of-sample)', 'period', '2024-2026', 'trades', 109, 'win_rate', 39.4, 'profit_factor', 1.26, 'total_r', 16.9, 'max_drawdown_r', 9.2)),
      'note', 'Not validated yet: too few trades in 2017-2021. Two weeks of admin-only live testing first.')),
  updated_at = now()
WHERE key = 'structure';
UPDATE public.machines SET
  switches = switches || '{"master": true, "monitoring": true, "customer": true, "customer_trades": false}'::jsonb,
  validation = validation || jsonb_build_object(
    'public', jsonb_build_object('stage', 'notices', 'items', jsonb_build_array(
      jsonb_build_object('label', 'NFP · XAUUSD first 15 min', 'period', '2022-2026', 'trades', 55, 'range_usd', 17.3, 'up_pct', 47),
      jsonb_build_object('label', 'CPI · XAUUSD first 15 min', 'period', '2022-2026', 'trades', 57, 'range_usd', 19.9, 'up_pct', 68),
      jsonb_build_object('label', 'FOMC · XAUUSD first 15 min', 'period', '2022-2026', 'trades', 39, 'range_usd', 13.7, 'up_pct', 51)),
      'note', 'News warnings and 10-minute notices. No news trade has passed testing yet (NEWS-1, NEWS-2 rejected).')),
  updated_at = now()
WHERE key = 'news';

-- 5. Public catalogue: each machine's state, live results and evidence (no private data).
CREATE OR REPLACE FUNCTION public.machine_catalog()
RETURNS TABLE (key text, product_id uuid, slug text, sort integer, name jsonb, strategy_version text, stage text, customer_open boolean,
  running boolean, worker_status text, worker_seen timestamptz, market text, signals integer, closed integer, wins integer, net_r numeric, evidence jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT m.key, m.product_id, p.slug, m.sort, m.name, m.strategy_version, m.validation_status,
    (m.key = 'trend' OR coalesce((m.switches->>'customer')::boolean, false)),
    CASE WHEN m.key = 'trend'
      THEN coalesce(((SELECT value FROM public.machine_settings WHERE key = 'controls')->>'master')::boolean
        AND ((SELECT value FROM public.machine_settings WHERE key = 'controls')->>'scanner')::boolean, false)
      ELSE coalesce((m.switches->>'master')::boolean, false) END,
    hb.status, hb.last_seen,
    (SELECT h.info->>'market' FROM public.worker_heartbeats h WHERE h.worker = 'machine_alerts'),
    coalesce(st.n, 0), coalesce(st.closed, 0), coalesce(st.wins, 0), coalesce(st.net_r, 0),
    coalesce(m.validation->'public', '{}'::jsonb)
  FROM public.machines m
  LEFT JOIN public.products p ON p.id = m.product_id
  LEFT JOIN public.worker_heartbeats hb ON hb.worker = CASE m.key WHEN 'trend' THEN 'signal_scanner' WHEN 'structure' THEN 'structure_scanner' ELSE 'news_monitor' END
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS n, count(r.closed_at)::int AS closed, count(*) FILTER (WHERE r.r > 0.05)::int AS wins, round(coalesce(sum(r.r), 0), 2) AS net_r
    FROM public.trading_signals g LEFT JOIN private.signal_results r ON r.signal_id = g.id
    WHERE g.machine_key = m.key AND g.review IN ('auto', 'approved')
      AND g.created_at >= coalesce((m.validation->>'live_since')::timestamptz, now())
  ) st ON true
  ORDER BY m.sort
$$;
REVOKE ALL ON FUNCTION public.machine_catalog() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.machine_catalog() TO anon, authenticated;

-- 6. Per-machine access: a member sees a machine's signals only with an active plan of that machine's product, and for
--    Machines 2 and 3 only once the admin has opened them to customers.
CREATE OR REPLACE FUNCTION public.has_machine_access(p_machine text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.subscriptions s
    JOIN public.machine_plans mp ON mp.id = s.plan_id
    JOIN public.machines m ON m.product_id = mp.product_id
    WHERE s.user_id = auth.uid() AND s.status = 'active' AND s.starts_at <= now() AND s.ends_at > now()
      AND m.key = p_machine AND (m.key = 'trend' OR coalesce((m.switches->>'customer')::boolean, false))
  )
$$;
REVOKE ALL ON FUNCTION public.has_machine_access(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_machine_access(text) TO authenticated;

DROP POLICY IF EXISTS trading_signals_read ON public.trading_signals;
CREATE POLICY trading_signals_read ON public.trading_signals FOR SELECT
  USING (public.is_admin() OR (public.has_machine_access(machine_key) AND review IN ('auto', 'approved')));
DROP POLICY IF EXISTS signal_updates_read ON public.signal_updates;
CREATE POLICY signal_updates_read ON public.signal_updates FOR SELECT
  USING (public.is_admin() OR EXISTS (SELECT 1 FROM public.trading_signals g WHERE g.id = signal_updates.signal_id AND public.has_machine_access(g.machine_key)));

-- 7. Members do not run backtests (admin only); their old requests stay for the record.
DROP POLICY IF EXISTS backtest_jobs_user_insert ON public.backtest_jobs;
DROP POLICY IF EXISTS backtest_jobs_user_select ON public.backtest_jobs;

-- 8. ZENVO in the websites section.
INSERT INTO public.websites (title, description, url, image_url, client, kind, tags, year, featured, published, sort)
SELECT '{"so": "ZENVO", "en": "ZENVO", "ar": "ZENVO"}'::jsonb,
  '{"so": "Boorsada USD ee dijitaalka ah: lacag ku shubo EVC Plus ama eDahab, u dir macaamiisha ZENVO, kana bixi lambarkaaga. Soomaali, English iyo Carabi.", "en": "A digital USD wallet: add money from EVC Plus or eDahab, send it to other ZENVO customers and withdraw to your own number. Somali, English and Arabic.", "ar": "محفظة رقمية بالدولار: أضف المال من EVC Plus أو eDahab، أرسله لعملاء ZENVO واسحبه إلى رقمك. بالصومالية والإنجليزية والعربية."}'::jsonb,
  'https://zenvo-nine.vercel.app/', '/websites/zenvo.jpg', 'ZENVO', 'built', ARRAY['Fintech', 'Next.js', 'Wallet'], 2026, true, true, 2
WHERE NOT EXISTS (SELECT 1 FROM public.websites WHERE url LIKE 'https://zenvo-nine.vercel.app%');

-- 9. Tracker notes carry the event time, so each member reads it on their own clock.
DO $do$
DECLARE src text;
BEGIN
  SELECT pg_get_functiondef('public.track_xau_signals()'::regprocedure) INTO src;
  IF position('''at'', ev->>''at''' IN src) = 0 THEN
    src := replace(src, '''machine'', s.machine_key));', '''machine'', s.machine_key, ''at'', ev->>''at''));');
    EXECUTE src;
  END IF;
END
$do$;
