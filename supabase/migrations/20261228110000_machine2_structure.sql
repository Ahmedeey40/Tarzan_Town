-- Machine 2 (2026-12-28): a separate product built on the market-structure research model (TSC). It has no validated
-- version yet (TSC-1 rejected on sample size, TSC-2 and TSC-3 rejected on the training period), so it cannot send signals: its
-- switches exist but the scanner only runs a version whose validation_status is 'validated'.

ALTER TABLE public.machines ADD COLUMN IF NOT EXISTS switches jsonb NOT NULL DEFAULT '{}'::jsonb;

INSERT INTO public.products (slug, kind, name, summary, tags, currency, published, sort)
VALUES ('structure-machine', 'machine',
  '{"so": "Mashiinka 2 · Market Structure (V1)", "en": "Machine 2 · Market Structure (V1)", "ar": "الآلة 2 · هيكل السوق (V1)"}'::jsonb,
  '{"so": "Mashiin gooni ah oo ku dhisan market structure (trend, pullback, CHOCH, liquidity). Signals wuxuu bixinayaa kaliya marka version uu ka gudbo backtest iyo validation.", "en": "A separate machine built on market structure (trend, pullback, CHOCH, liquidity). It sends signals only once a version passes backtesting and validation.", "ar": "آلة مستقلة مبنية على هيكل السوق. ترسل الإشارات فقط بعد نجاح الاختبار والتحقق."}'::jsonb,
  ARRAY['XAUUSD', 'Market structure'], 'USD', false, 1)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.machines (key, product_id, name, strategy_key, strategy_version, validation_status, validation, switches, sort)
SELECT 'structure', p.id,
  '{"so": "Mashiinka 2 · Market Structure (V1)", "en": "Machine 2 · Market Structure (V1)", "ar": "الآلة 2 · هيكل السوق (V1)"}'::jsonb,
  'tsc', 'TSC-3', 'research',
  jsonb_build_object('attempts', jsonb_build_array(
    jsonb_build_object('version', 'TSC-1', 'result', 'rejected', 'reason', 'Too few trades: XAUUSD NORMAL H1 7 trades in 2017-2026 (minimum 30 per segment). Decided before any result was looked at.'),
    jsonb_build_object('version', 'TSC-2', 'result', 'rejected', 'reason', 'Training period 2017-2021 negative for all 8 variants (profit factor 0.27-0.80). Validation and out-of-sample were not used.'),
    jsonb_build_object('version', 'TSC-3', 'result', 'rejected', 'reason', 'Dow-structure trend + pullback + 3-candle break: training 2017-2021 SCALP PF 0.99 (-0.1R, 41 trades), NORMAL PF 0.77 (-5.9R, 38 trades). Validation and out-of-sample were not used.'),
    jsonb_build_object('version', 'SMC-LAB-1', 'result', 'rejected', 'reason', 'Five SMC models from the owner''s chart (sweep+MSS+FVG, OB+OTE, SFP, Asian sweep, breaker). Train: none had 30+ positive trades; follow-up of models 1 and 5 lost in validation 2022-2023 (-4.7R, -5.9R).'),
    jsonb_build_object('version', 'PRS-1', 'result', 'rejected', 'reason', 'Premium/discount range structure, no indicators. Train 2017-2021 slightly positive (PF 1.06 / 1.02), validation 2022-2023 negative (-14.6R / -12.0R), out-of-sample 2024-2026 positive (+37.2R / +51.1R), BTCUSD negative (-34.5R / -27.1R).'),
    jsonb_build_object('version', 'H4S-1', 'result', 'rejected', 'reason', 'H4 swing structure, D1 bias, no indicators. Train 2017-2021 best variant PF 1.14 (+5.0R, 92 trades); validation 2022-2023 PF 0.67 (-6.6R); out-of-sample 2024-2026 PF 1.30 (+8.0R).'),
    jsonb_build_object('version', 'SMC-MTF-1', 'result', 'rejected', 'reason', 'Owner''s own SMC model (H4/H1 direction, M30 CHoCH, M15 OB/FVG/IFVG/BBR retest, engulfing/sweep/rejection close, M5 SCALP 2R / M15 NORMAL 3R). SCALP: train +7.8R (PF 1.24), validation +15.3R (PF 1.44), out-of-sample -9.9R (PF 0.96, drawdown 36R). NORMAL: train +9.7R, validation -17.9R, out-of-sample -12.7R. BTCUSD negative (-20.1R / -30.4R).'),
    jsonb_build_object('version', 'SMC-HTF-1', 'result', 'rejected', 'reason', 'Class-video model (4H OB/FVG/BBR first visit, H1 liquidity sweep, M5/M15 CHoCH close, room to 4H liquidity). Train 2017-2021 under 30 trades in every variant (SCALP 11, NORMAL 5). Information only: SCALP out-of-sample 2024-2026 109 trades PF 1.26 +16.9R; NORMAL negative; BTCUSD negative. Candidate for an admin-only forward test at most.'),
    jsonb_build_object('version', 'SMC-L2L-1', 'result', 'rejected', 'reason', 'Liquidity to liquidity, XAUUSD only (H1/H4 zone, start pool swept, M5/M15 CHoCH close, target at the next opposing liquidity: SCALP >= 1.5R capped at 4R, DAY 3-8R). Train 2017-2021 negative in all 8 variants (SCALP best -3.2R, PF 0.88; DAY best -18.4R, PF 0.59). Validation and out-of-sample not used. SMT not tested: no DXY/XAGUSD history.')),
    'rules', 'docs/machine/strategy-tsc1.md'),
  '{"master": false, "xauusd": true, "btcusd": false, "scalp": true, "normal": true, "telegram": true}'::jsonb, 2
FROM public.products p WHERE p.slug = 'structure-machine'
ON CONFLICT (key) DO NOTHING;
