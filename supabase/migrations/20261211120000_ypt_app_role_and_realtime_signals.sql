-- Study Step 17 (DB-only integration, docs/study/design.md §8.3 / §8.4):
-- 1. Dedicated login role `ypt_app` for the YPT-for-me app, limited to the study_* tables
-- 2. ypt_app RLS policies scoped by the per-transaction setting `app.user_id`
-- 3. Public Realtime signal table `study_realtime_signals` for YPT-for-me's public dashboard
--
-- The ypt_app password is NOT set here. Set it separately in the SQL Editor
-- (`alter role ypt_app with password '...'`) and keep it only in YPT-for-me's
-- Vercel environment variables.

-- ============================================================================
-- 1. Role
-- ============================================================================
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'ypt_app') then
    create role ypt_app login noinherit nobypassrls nocreatedb nocreaterole;
  end if;
end
$$;

alter role ypt_app set statement_timeout = '15s';

grant usage on schema public to ypt_app;

-- ============================================================================
-- 2. Table privileges (study_* only)
-- ============================================================================
grant select, insert, update, delete on table public.study_settings to ypt_app;
grant select, insert, update, delete on table public.study_categories to ypt_app;
grant select, insert, update, delete on table public.study_spots to ypt_app;

-- study_sessions: YPT-for-me must never set or overwrite the LifeOS plan links
-- (goal_id / project_id / task_id), nor move a row to another user.
grant select, delete on table public.study_sessions to ypt_app;
grant insert (
  id, user_id, category_id, spot_id,
  location_label, memo, tag_id, wifi_ssid, latitude, longitude,
  weather_code, temperature_c, pressure_hpa, pressure_diff_3h, pressure_diff_6h,
  day_type, univ_period, needs_review, start_event_id, stop_event_id,
  started_at, ended_at, duration_sec, created_at
) on table public.study_sessions to ypt_app;
grant update (
  category_id, spot_id,
  location_label, memo, tag_id, wifi_ssid, latitude, longitude,
  weather_code, temperature_c, pressure_hpa, pressure_diff_3h, pressure_diff_6h,
  day_type, univ_period, needs_review, start_event_id, stop_event_id,
  started_at, ended_at, duration_sec
) on table public.study_sessions to ypt_app;

-- ============================================================================
-- 3. RLS policies for ypt_app
-- ============================================================================
-- YPT-for-me runs `select set_config('app.user_id', '<uuid>', true)` at the
-- start of every transaction. Without it, current_setting(...) is NULL and no
-- row matches.
drop policy if exists "ypt_app can manage study_settings of app.user_id" on public.study_settings;
create policy "ypt_app can manage study_settings of app.user_id"
  on public.study_settings
  for all
  to ypt_app
  using (user_id = (select nullif(current_setting('app.user_id', true), '')::uuid))
  with check (user_id = (select nullif(current_setting('app.user_id', true), '')::uuid));

drop policy if exists "ypt_app can manage study_categories of app.user_id" on public.study_categories;
create policy "ypt_app can manage study_categories of app.user_id"
  on public.study_categories
  for all
  to ypt_app
  using (user_id = (select nullif(current_setting('app.user_id', true), '')::uuid))
  with check (user_id = (select nullif(current_setting('app.user_id', true), '')::uuid));

drop policy if exists "ypt_app can manage study_spots of app.user_id" on public.study_spots;
create policy "ypt_app can manage study_spots of app.user_id"
  on public.study_spots
  for all
  to ypt_app
  using (user_id = (select nullif(current_setting('app.user_id', true), '')::uuid))
  with check (user_id = (select nullif(current_setting('app.user_id', true), '')::uuid));

drop policy if exists "ypt_app can manage study_sessions of app.user_id" on public.study_sessions;
create policy "ypt_app can manage study_sessions of app.user_id"
  on public.study_sessions
  for all
  to ypt_app
  using (user_id = (select nullif(current_setting('app.user_id', true), '')::uuid))
  with check (user_id = (select nullif(current_setting('app.user_id', true), '')::uuid));

-- ============================================================================
-- 4. Public Realtime signal table
-- ============================================================================
-- Holds only "which user's sessions changed, and when". No location, category,
-- memo or Wi-Fi data. YPT-for-me's public dashboard subscribes with the
-- publishable (anon) key and refetches through its own API.
create table if not exists public.study_realtime_signals (
  user_id uuid primary key references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);

alter table public.study_realtime_signals enable row level security;

revoke all on table public.study_realtime_signals from anon, authenticated, ypt_app;
grant select on table public.study_realtime_signals to anon;

drop policy if exists "Anyone can read study realtime signals" on public.study_realtime_signals;
create policy "Anyone can read study realtime signals"
  on public.study_realtime_signals
  for select
  to anon
  using (true);

create or replace function public.bump_study_realtime_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := coalesce(new.user_id, old.user_id);
begin
  -- Skip when the user itself is being deleted (auth.users -> study_sessions
  -- ON DELETE CASCADE); inserting then would violate the auth.users FK.
  insert into public.study_realtime_signals (user_id, updated_at)
  select v_user_id, now()
  where exists (select 1 from auth.users where id = v_user_id)
  on conflict (user_id) do update set updated_at = excluded.updated_at;
  return null;
end;
$$;

revoke all on function public.bump_study_realtime_signal() from public, anon, authenticated;

drop trigger if exists study_sessions_realtime_signal_trg on public.study_sessions;
create trigger study_sessions_realtime_signal_trg
  after insert or update or delete on public.study_sessions
  for each row
  execute function public.bump_study_realtime_signal();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'study_realtime_signals'
    ) then
    alter publication supabase_realtime add table public.study_realtime_signals;
  end if;
end
$$;
