-- Run once in the Supabase SQL Editor.

create table if not exists public.allowed_users (
  email text primary key check (email = lower(btrim(email)))
);

create table if not exists public.subreddits (
  name text primary key,
  active boolean not null default true,
  added_at timestamptz not null default now()
);

create table if not exists public.leads (
  post_id text primary key,
  subreddit text,
  title text,
  body text,
  url text,
  author text,
  created_utc timestamptz,
  service text,
  region text,
  intent_score integer,
  reason text,
  status text not null default 'new',
  notes text,
  found_at timestamptz not null default now()
);

alter table public.allowed_users enable row level security;
alter table public.subreddits enable row level security;
alter table public.leads enable row level security;

-- Only database administrators/service-role workflows may manage the allowlist.
revoke all on table public.allowed_users, public.subreddits, public.leads
  from anon, authenticated;
grant select, insert, delete on table public.subreddits to authenticated;
grant select, update on table public.leads to authenticated;

drop policy if exists "team read subs" on public.subreddits;
drop policy if exists "team add subs" on public.subreddits;
drop policy if exists "team delete subs" on public.subreddits;
drop policy if exists "team read leads" on public.leads;
drop policy if exists "team update leads" on public.leads;
drop policy if exists "team read subreddits" on public.subreddits;
drop policy if exists "team add subreddits" on public.subreddits;
drop policy if exists "team delete subreddits" on public.subreddits;

create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.allowed_users
    where lower(email) = lower((select auth.jwt() ->> 'email'))
  );
$function$;

revoke all on function public.is_member() from public;
grant execute on function public.is_member() to authenticated;

create policy "team read subreddits"
  on public.subreddits for select to authenticated
  using ((select public.is_member()));
create policy "team add subreddits"
  on public.subreddits for insert to authenticated
  with check ((select public.is_member()));
create policy "team delete subreddits"
  on public.subreddits for delete to authenticated
  using ((select public.is_member()));

create policy "team read leads"
  on public.leads for select to authenticated
  using ((select public.is_member()));
create policy "team update leads"
  on public.leads for update to authenticated
  using ((select public.is_member()))
  with check ((select public.is_member()));

-- Add approved Google account email addresses from the SQL Editor, normalized
-- to lowercase, for example:
-- insert into public.allowed_users (email)
-- values (lower(btrim('you@example.com')));

-- Configure Google OAuth under Authentication > Sign In / Providers in the
-- Supabase Dashboard. Google client credentials belong there, not in this file.
