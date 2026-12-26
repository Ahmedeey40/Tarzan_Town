-- Register the BBR + FVG strategy. It stays switched off until the admin enables it.
insert into public.strategies (key, name, family, sort, description, implemented, enabled)
values ('bbr_fvg', 'BBR + FVG retest', 'smc', 9, '{"en": "M5, outside London and New York: breaker block with fair value gap, wick rejection, range break, retest, target 3R.", "so": "M5, ka baxsan London iyo New York: breaker block iyo fair value gap, wick rejection, jabinta range, retest, TP 3R."}', true, false)
on conflict (key) do nothing;
