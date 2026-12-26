-- Keep upcoming economic-calendar lookups fast and activate the configured Forex Factory weekly feed.
create index if not exists news_events_scheduled_at_idx
  on public.news_events (scheduled_at);

update public.market_data_sources
set enabled = true, last_error = null
where kind = 'news'
  and base_url = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';

insert into public.market_data_sources (name, kind, base_url, enabled, priority, limits)
select
  'Forex Factory calendar (this week)',
  'news',
  'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
  true,
  1,
  'Weekly economic calendar. Import runs automatically; USD events are used for XAUUSD protection. No historical calendar feed.'
where not exists (
  select 1 from public.market_data_sources
  where kind = 'news'
    and base_url = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json'
);
