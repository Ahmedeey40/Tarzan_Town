-- Tarzan Town — database for the website, the admin and real user accounts.
-- Text that visitors read is stored per language: {"en": "...", "so": "...", "ar": "..."}.
-- Row Level Security is on for every table: visitors read what is published,
-- signed-in people write only their own rows, the admin manages everything.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '' check (char_length(full_name) <= 80),
  avatar_url  text check (avatar_url is null or char_length(avatar_url) <= 500),
  bio         text check (bio is null or char_length(bio) <= 500),
  role        text not null default 'user' check (role in ('user', 'admin')),
  is_public   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Emails that become admin when they sign up and confirm their email. Only the
-- database owner (SQL editor) can read or change this list.
create table public.admin_emails (
  email text primary key check (email = lower(email))
);

-- An admin is a confirmed account with the admin role.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = auth.uid() and p.role = 'admin' and u.email_confirmed_at is not null
  );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)), 80),
    case when exists (select 1 from public.admin_emails a where a.email = lower(new.email)) then 'admin' else 'user' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- People cannot give themselves the admin role.
create or replace function public.guard_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'Only an admin can change roles.';
  end if;
  if new.role is distinct from old.role and new.id = auth.uid() then
    raise exception 'You cannot change your own role.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_guard
  before update on public.profiles
  for each row execute function public.guard_profile();

-- ---------------------------------------------------------------------------
-- Site content (managed by the admin)
-- ---------------------------------------------------------------------------
-- One row per group: site, hero, about, contact, socials, seo, build_types.
create table public.settings (
  key        text primary key check (key ~ '^[a-z_]{2,40}$'),
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.products (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        jsonb not null default '{}'::jsonb,
  summary     jsonb not null default '{}'::jsonb,
  description jsonb not null default '{}'::jsonb,
  price       numeric(12, 2) check (price is null or price >= 0),
  currency    text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  image_url   text,
  buy_url     text,
  tags        text[] not null default '{}',
  featured    boolean not null default false,
  published   boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Websites Ahmed Developer built, redesigned or fixed.
create table public.websites (
  id          uuid primary key default gen_random_uuid(),
  title       jsonb not null default '{}'::jsonb,
  description jsonb not null default '{}'::jsonb,
  url         text not null check (url ~ '^https?://'),
  image_url   text,
  client      text,
  kind        text not null default 'built' check (kind in ('built', 'redesigned', 'fixed')),
  tags        text[] not null default '{}',
  year        integer check (year is null or year between 2000 and 2100),
  featured    boolean not null default true,
  published   boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.services (
  id          uuid primary key default gen_random_uuid(),
  icon        text not null default 'code',
  title       jsonb not null default '{}'::jsonb,
  description jsonb not null default '{}'::jsonb,
  published   boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now()
);

create table public.skills (
  id         uuid primary key default gen_random_uuid(),
  category   text not null check (category in ('frontend', 'backend', 'database', 'systems', 'design', 'tools')),
  name       text not null check (char_length(name) <= 40),
  published  boolean not null default true,
  sort       integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.designs (
  id          uuid primary key default gen_random_uuid(),
  title       jsonb not null default '{}'::jsonb,
  description jsonb not null default '{}'::jsonb,
  category    jsonb not null default '{}'::jsonb,
  image_url   text not null,
  link_url    text,
  published   boolean not null default true,
  sort        integer not null default 0,
  created_at  timestamptz not null default now()
);

-- Takes: AI image prompts with their picture. Signed-in people can send one for review.
create table public.takes (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 2 and 120),
  prompt     text not null check (char_length(prompt) between 10 and 3000),
  image_url  text not null,
  author_id  uuid references public.profiles (id) on delete set null,
  status     text not null default 'pending' check (status in ('pending', 'published', 'rejected')),
  sort       integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.videos (
  id         uuid primary key default gen_random_uuid(),
  youtube_id text not null check (youtube_id ~ '^[A-Za-z0-9_-]{6,20}$'),
  title      jsonb not null default '{}'::jsonb,
  kind       text not null default 'short' check (kind in ('short', 'video')),
  published  boolean not null default true,
  sort       integer not null default 0,
  created_at timestamptz not null default now()
);

-- Reviews come from signed-in people and show after the admin approves them.
create table public.testimonials (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles (id) on delete set null,
  name       text not null check (char_length(name) between 2 and 60),
  role       text check (role is null or char_length(role) <= 60),
  body       text not null check (char_length(body) between 10 and 600),
  rating     integer not null default 5 check (rating between 1 and 5),
  status     text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

-- Contact form messages. Only the admin reads them.
create table public.messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references public.profiles (id) on delete set null,
  name       text not null check (char_length(name) between 2 and 80),
  email      text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 160),
  subject    text check (subject is null or char_length(subject) <= 120),
  body       text not null check (char_length(body) between 10 and 4000),
  status     text not null default 'new' check (status in ('new', 'read', 'archived')),
  created_at timestamptz not null default now()
);

-- Text pages: learn, how-it-works, help, community, terms, privacy and page intros.
create table public.pages (
  slug       text primary key check (slug ~ '^[a-z]+(-[a-z]+)*$'),
  title      jsonb not null default '{}'::jsonb,
  intro      jsonb not null default '{}'::jsonb,
  body       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table public.faqs (
  id        uuid primary key default gen_random_uuid(),
  category  text not null default 'general' check (category in ('general', 'account', 'services', 'technical')),
  question  jsonb not null default '{}'::jsonb,
  answer    jsonb not null default '{}'::jsonb,
  published boolean not null default true,
  sort      integer not null default 0
);

-- Community: discussions and replies by signed-in people.
create table public.posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references public.profiles (id) on delete cascade,
  title      text not null check (char_length(title) between 4 and 140),
  body       text not null check (char_length(body) between 10 and 5000),
  status     text not null default 'published' check (status in ('published', 'hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts (id) on delete cascade,
  author_id  uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(body) between 2 and 2000),
  status     text not null default 'published' check (status in ('published', 'hidden')),
  created_at timestamptz not null default now()
);

create index products_list on public.products (published, featured, sort);
create index websites_list on public.websites (published, featured, sort);
create index takes_list on public.takes (status, sort, created_at desc);
create index takes_author on public.takes (author_id);
create index testimonials_list on public.testimonials (status, created_at desc);
create index messages_list on public.messages (status, created_at desc);
create index posts_list on public.posts (status, created_at desc);
create index posts_author on public.posts (author_id);
create index comments_post on public.comments (post_id, created_at);

-- updated_at on edits
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();
create trigger websites_touch before update on public.websites for each row execute function public.touch_updated_at();
create trigger posts_touch before update on public.posts for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Limits against spam (checked in the database, so no client can skip them)
-- ---------------------------------------------------------------------------
create or replace function public.limit_rate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recent integer;
begin
  if public.is_admin() then
    return new;
  end if;
  if tg_table_name = 'messages' then
    select count(*) into recent from public.messages
      where lower(email) = lower(new.email) and created_at > now() - interval '1 hour';
    if recent >= 3 then raise exception 'Too many messages. Please try again later.'; end if;
    select count(*) into recent from public.messages where created_at > now() - interval '10 minutes';
    if recent >= 30 then raise exception 'Too many messages. Please try again later.'; end if;
  elsif tg_table_name = 'posts' then
    select count(*) into recent from public.posts where author_id = new.author_id and created_at > now() - interval '1 hour';
    if recent >= 5 then raise exception 'You are posting too fast. Please wait a little.'; end if;
  elsif tg_table_name = 'comments' then
    select count(*) into recent from public.comments where author_id = new.author_id and created_at > now() - interval '10 minutes';
    if recent >= 10 then raise exception 'You are posting too fast. Please wait a little.'; end if;
  elsif tg_table_name = 'takes' then
    select count(*) into recent from public.takes where author_id = new.author_id and status = 'pending';
    if recent >= 5 then raise exception 'You already have 5 takes waiting for review.'; end if;
  elsif tg_table_name = 'testimonials' then
    select count(*) into recent from public.testimonials where user_id = new.user_id and status = 'pending';
    if recent >= 1 then raise exception 'Your review is already waiting for approval.'; end if;
  end if;
  return new;
end;
$$;

create trigger messages_limit before insert on public.messages for each row execute function public.limit_rate();
create trigger posts_limit before insert on public.posts for each row execute function public.limit_rate();
create trigger comments_limit before insert on public.comments for each row execute function public.limit_rate();
create trigger takes_limit before insert on public.takes for each row execute function public.limit_rate();
create trigger testimonials_limit before insert on public.testimonials for each row execute function public.limit_rate();

-- People may only edit the words of their own posts, not their status or author.
create or replace function public.guard_own_edit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_admin() then
    return new;
  end if;
  if tg_table_name = 'posts' then
    if new.author_id <> old.author_id or new.status <> old.status then
      raise exception 'Not allowed.';
    end if;
  elsif tg_table_name = 'comments' then
    if new.author_id <> old.author_id or new.status <> old.status or new.post_id <> old.post_id then
      raise exception 'Not allowed.';
    end if;
  end if;
  return new;
end;
$$;

create trigger posts_guard before update on public.posts for each row execute function public.guard_own_edit();
create trigger comments_guard before update on public.comments for each row execute function public.guard_own_edit();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.admin_emails enable row level security;
alter table public.settings enable row level security;
alter table public.products enable row level security;
alter table public.websites enable row level security;
alter table public.services enable row level security;
alter table public.skills enable row level security;
alter table public.designs enable row level security;
alter table public.takes enable row level security;
alter table public.videos enable row level security;
alter table public.testimonials enable row level security;
alter table public.messages enable row level security;
alter table public.pages enable row level security;
alter table public.faqs enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;

-- profiles
create policy profiles_read on public.profiles for select
  using (is_public or id = auth.uid() or public.is_admin());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- settings, pages: everyone reads, the admin writes
create policy settings_read on public.settings for select using (true);
create policy settings_admin on public.settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy pages_read on public.pages for select using (true);
create policy pages_admin on public.pages for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- published content: everyone reads what is published, the admin manages all
create policy products_read on public.products for select using (published or public.is_admin());
create policy products_admin on public.products for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy websites_read on public.websites for select using (published or public.is_admin());
create policy websites_admin on public.websites for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy services_read on public.services for select using (published or public.is_admin());
create policy services_admin on public.services for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy skills_read on public.skills for select using (published or public.is_admin());
create policy skills_admin on public.skills for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy designs_read on public.designs for select using (published or public.is_admin());
create policy designs_admin on public.designs for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy videos_read on public.videos for select using (published or public.is_admin());
create policy videos_admin on public.videos for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy faqs_read on public.faqs for select using (published or public.is_admin());
create policy faqs_admin on public.faqs for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- takes: published for all, own submissions for their author
create policy takes_read on public.takes for select
  using (status = 'published' or author_id = auth.uid() or public.is_admin());
create policy takes_submit on public.takes for insert to authenticated
  with check (author_id = auth.uid() and status = 'pending');
create policy takes_delete_own on public.takes for delete to authenticated
  using ((author_id = auth.uid() and status = 'pending') or public.is_admin());
create policy takes_admin on public.takes for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy takes_admin_insert on public.takes for insert to authenticated with check (public.is_admin());

-- testimonials
create policy testimonials_read on public.testimonials for select
  using (status = 'approved' or user_id = auth.uid() or public.is_admin());
create policy testimonials_submit on public.testimonials for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');
create policy testimonials_admin on public.testimonials for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy testimonials_delete on public.testimonials for delete to authenticated using (public.is_admin() or (user_id = auth.uid() and status = 'pending'));

-- messages: anyone sends, only the admin reads
create policy messages_send on public.messages for insert
  with check (status = 'new' and (user_id is null or user_id = auth.uid()));
create policy messages_admin_read on public.messages for select to authenticated using (public.is_admin());
create policy messages_admin_update on public.messages for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy messages_admin_delete on public.messages for delete to authenticated using (public.is_admin());

-- community
create policy posts_read on public.posts for select
  using (status = 'published' or author_id = auth.uid() or public.is_admin());
create policy posts_create on public.posts for insert to authenticated
  with check (author_id = auth.uid() and status = 'published');
create policy posts_update on public.posts for update to authenticated
  using (author_id = auth.uid() or public.is_admin())
  with check (author_id = auth.uid() or public.is_admin());
create policy posts_delete on public.posts for delete to authenticated
  using (author_id = auth.uid() or public.is_admin());

create policy comments_read on public.comments for select
  using (
    (status = 'published' and exists (select 1 from public.posts p where p.id = post_id and p.status = 'published'))
    or author_id = auth.uid() or public.is_admin()
  );
create policy comments_create on public.comments for insert to authenticated
  with check (
    author_id = auth.uid() and status = 'published'
    and exists (select 1 from public.posts p where p.id = post_id and p.status = 'published')
  );
create policy comments_update on public.comments for update to authenticated
  using (author_id = auth.uid() or public.is_admin())
  with check (author_id = auth.uid() or public.is_admin());
create policy comments_delete on public.comments for delete to authenticated
  using (author_id = auth.uid() or public.is_admin());

-- admin_emails has no policies: nobody reads it through the API.

-- ---------------------------------------------------------------------------
-- Storage: media (admin pictures) and uploads (people's avatars and takes)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('media', 'media', true, 5242880, array['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  ('uploads', 'uploads', true, 3145728, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy media_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_admin());
create policy media_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_admin());
create policy media_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_admin());

create policy uploads_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);
create policy uploads_own_update on storage.objects for update to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);
create policy uploads_own_delete on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
