-- Each machine gets its own name on the site, in Telegram and on its cover (admin, 28 Dec 2026): no "Machine 1/2/3" in front.
UPDATE public.products SET
  name = '{"so": "AURUM TREND", "en": "AURUM TREND", "ar": "AURUM TREND"}'::jsonb,
  summary = '{"so": "Aaladda signals-ka dahabka iyo BTC: waxay raacdaa trend-ka D1/H4 oo waxay sugtaa pullback. Scalp 2R, Day 3R, BTC 4R, Telegram 24/7.", "en": "The gold and BTC signal machine: it follows the D1/H4 trend and waits for the pullback. Scalp 2R, Day 3R, BTC 4R, on Telegram 24/7.", "ar": "آلة إشارات الذهب والبيتكوين: تتبع اتجاه D1/H4 وتنتظر التصحيح. سكالب 2R، يومي 3R، بيتكوين 4R على تيليجرام 24/7."}'::jsonb,
  updated_at = now() WHERE slug = 'xauusd-machine';
UPDATE public.products SET
  name = '{"so": "LIQUIDITY HUNTER", "en": "LIQUIDITY HUNTER", "ar": "LIQUIDITY HUNTER"}'::jsonb,
  summary = '{"so": "Aaladda SMC ee XAUUSD: 4H zone, liquidity sweep iyo CHoCH, entry marka candle-ku xirmo. Hadda waa tijaabo live.", "en": "The XAUUSD SMC machine: 4H zone, liquidity sweep and CHoCH, entry on the candle close. In live testing now.", "ar": "آلة SMC للذهب: منطقة 4H، سحب السيولة وCHoCH، الدخول عند إغلاق الشمعة. قيد الاختبار المباشر الآن."}'::jsonb,
  updated_at = now() WHERE slug = 'structure-machine';
UPDATE public.products SET
  name = '{"so": "NEWS RADAR", "en": "NEWS RADAR", "ar": "NEWS RADAR"}'::jsonb,
  summary = '{"so": "Aaladda wararka dhaqaalaha: digniin marka London furmo, fariin 10 daqiiqo kahor CPI, NFP, FOMC, iyo taariikhda falcelinta dahabka.", "en": "The economic news machine: a warning at the London open, a notice 10 minutes before CPI, NFP and FOMC, and gold''s past reaction.", "ar": "آلة الأخبار الاقتصادية: تنبيه عند افتتاح لندن وتنبيه قبل 10 دقائق من CPI وNFP وFOMC مع رد فعل الذهب السابق."}'::jsonb,
  updated_at = now() WHERE slug = 'news-machine';
UPDATE public.machines SET name = '{"so": "AURUM TREND", "en": "AURUM TREND", "ar": "AURUM TREND"}'::jsonb, updated_at = now() WHERE key = 'trend';
UPDATE public.machines SET name = '{"so": "LIQUIDITY HUNTER", "en": "LIQUIDITY HUNTER", "ar": "LIQUIDITY HUNTER"}'::jsonb, updated_at = now() WHERE key = 'structure';
UPDATE public.machines SET name = '{"so": "NEWS RADAR", "en": "NEWS RADAR", "ar": "NEWS RADAR"}'::jsonb, updated_at = now() WHERE key = 'news';
