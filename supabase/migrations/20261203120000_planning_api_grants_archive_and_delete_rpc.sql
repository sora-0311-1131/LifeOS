-- Planning API Step 2:
-- 1. Grant CRUD privileges on the 6 planning tables to service_role
-- 2. Create archive table public.planning_deleted_records with RLS
-- 3. Create transactional RPC public.delete_planning_record

-- ============================================================================
-- 1. service_role grants on existing planning tables
-- ============================================================================
-- Keep anon (revoked) and authenticated (own-row RLS) privileges untouched.
-- Service Role code must still filter every query by user_id.
grant select, insert, update, delete on table public.periods to service_role;
grant select, insert, update, delete on table public.goals to service_role;
grant select, insert, update, delete on table public.non_goals to service_role;
grant select, insert, update, delete on table public.projects to service_role;
grant select, insert, update, delete on table public.tasks to service_role;
grant select, insert, update, delete on table public.events to service_role;

-- ============================================================================
-- 2. Archive table: public.planning_deleted_records
-- ============================================================================
create table if not exists public.planning_deleted_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  table_name text not null,
  record_id uuid not null,
  data jsonb not null,
  detached jsonb not null default '{}'::jsonb,
  deleted_at timestamptz not null default now(),
  token_id uuid references public.api_tokens(id) on delete set null
);

create index if not exists planning_deleted_records_user_deleted_at_idx
  on public.planning_deleted_records (user_id, deleted_at desc);

create index if not exists planning_deleted_records_token_id_idx
  on public.planning_deleted_records (token_id)
  where token_id is not null;

-- Revoke Supabase default grants before applying least-privilege grants.
revoke all on table public.planning_deleted_records from anon, authenticated;
grant select on table public.planning_deleted_records to authenticated;
grant select, insert on table public.planning_deleted_records to service_role;

alter table public.planning_deleted_records enable row level security;

drop policy if exists "Users can view own planning_deleted_records" on public.planning_deleted_records;
create policy "Users can view own planning_deleted_records"
  on public.planning_deleted_records for select to authenticated
  using ((select auth.uid()) = user_id);

-- ============================================================================
-- 3. Transactional delete RPC: public.delete_planning_record
-- ============================================================================
create or replace function public.delete_planning_record(
  p_table_name text,
  p_record_id uuid,
  p_user_id uuid,
  p_token_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_row_data jsonb;
  v_detached jsonb := '{}'::jsonb;
  v_archive_id uuid;
  v_goals_count integer;
  v_non_goals_count integer;
  v_projects_count integer;
  v_tasks_count integer;
  v_detached_projects jsonb;
  v_detached_tasks jsonb;
  v_detached_sessions jsonb;
begin
  if p_table_name is null or p_table_name not in (
    'periods',
    'goals',
    'non_goals',
    'projects',
    'tasks',
    'events'
  ) then
    raise exception 'Invalid planning table name: %', coalesce(p_table_name, '<null>')
      using errcode = '22023';
  end if;

  if p_record_id is null or p_user_id is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Lock and snapshot the target row owned by p_user_id.
  if p_table_name = 'periods' then
    select to_jsonb(r)
      into v_row_data
      from public.periods as r
     where r.id = p_record_id
       and r.user_id = p_user_id
       for update;
  elsif p_table_name = 'goals' then
    select to_jsonb(r)
      into v_row_data
      from public.goals as r
     where r.id = p_record_id
       and r.user_id = p_user_id
       for update;
  elsif p_table_name = 'non_goals' then
    select to_jsonb(r)
      into v_row_data
      from public.non_goals as r
     where r.id = p_record_id
       and r.user_id = p_user_id
       for update;
  elsif p_table_name = 'projects' then
    select to_jsonb(r)
      into v_row_data
      from public.projects as r
     where r.id = p_record_id
       and r.user_id = p_user_id
       for update;
  elsif p_table_name = 'tasks' then
    select to_jsonb(r)
      into v_row_data
      from public.tasks as r
     where r.id = p_record_id
       and r.user_id = p_user_id
       for update;
  elsif p_table_name = 'events' then
    select to_jsonb(r)
      into v_row_data
      from public.events as r
     where r.id = p_record_id
       and r.user_id = p_user_id
       for update;
  end if;

  if v_row_data is null then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Period deletion: refuse if any child row references this period_id.
  -- Count across all rows referencing period_id so unexpected rows cannot
  -- cause an unhandled FK violation when deleting the period.
  if p_table_name = 'periods' then
    select count(*)::integer
      into v_goals_count
      from public.goals
     where period_id = p_record_id;

    select count(*)::integer
      into v_non_goals_count
      from public.non_goals
     where period_id = p_record_id;

    select count(*)::integer
      into v_projects_count
      from public.projects
     where period_id = p_record_id;

    select count(*)::integer
      into v_tasks_count
      from public.tasks
     where period_id = p_record_id;

    if v_goals_count > 0
       or v_non_goals_count > 0
       or v_projects_count > 0
       or v_tasks_count > 0 then
      return jsonb_build_object(
        'status', 'conflict',
        'children', jsonb_build_object(
          'goals', v_goals_count,
          'non_goals', v_non_goals_count,
          'projects', v_projects_count,
          'tasks', v_tasks_count
        )
      );
    end if;
  elsif p_table_name = 'projects' then
    with updated_tasks as (
      update public.tasks
         set project_id = null
       where project_id = p_record_id
         and user_id = p_user_id
      returning id
    )
    select coalesce(jsonb_agg(id order by id), '[]'::jsonb)
      into v_detached_tasks
      from updated_tasks;

    -- Snapshot study_sessions before DELETE triggers ON DELETE SET NULL.
    select coalesce(jsonb_agg(id order by id), '[]'::jsonb)
      into v_detached_sessions
      from public.study_sessions
     where project_id = p_record_id
       and user_id = p_user_id;

    v_detached := jsonb_build_object(
      'tasks', v_detached_tasks,
      'study_sessions', v_detached_sessions
    );
  elsif p_table_name = 'goals' then
    with updated_projects as (
      update public.projects
         set goal_id = null
       where goal_id = p_record_id
         and user_id = p_user_id
      returning id
    )
    select coalesce(jsonb_agg(id order by id), '[]'::jsonb)
      into v_detached_projects
      from updated_projects;

    with updated_tasks as (
      update public.tasks
         set goal_id = null
       where goal_id = p_record_id
         and user_id = p_user_id
      returning id
    )
    select coalesce(jsonb_agg(id order by id), '[]'::jsonb)
      into v_detached_tasks
      from updated_tasks;

    -- Snapshot study_sessions before DELETE triggers ON DELETE SET NULL.
    select coalesce(jsonb_agg(id order by id), '[]'::jsonb)
      into v_detached_sessions
      from public.study_sessions
     where goal_id = p_record_id
       and user_id = p_user_id;

    v_detached := jsonb_build_object(
      'projects', v_detached_projects,
      'tasks', v_detached_tasks,
      'study_sessions', v_detached_sessions
    );
  elsif p_table_name = 'tasks' then
    -- Snapshot study_sessions before DELETE triggers ON DELETE SET NULL.
    select coalesce(jsonb_agg(id order by id), '[]'::jsonb)
      into v_detached_sessions
      from public.study_sessions
     where task_id = p_record_id
       and user_id = p_user_id;

    v_detached := jsonb_build_object('study_sessions', v_detached_sessions);
  end if;

  insert into public.planning_deleted_records (
    user_id,
    table_name,
    record_id,
    data,
    detached,
    token_id
  )
  values (
    p_user_id,
    p_table_name,
    p_record_id,
    v_row_data,
    v_detached,
    p_token_id
  )
  returning id into v_archive_id;

  if p_table_name = 'periods' then
    delete from public.periods
     where id = p_record_id
       and user_id = p_user_id;
  elsif p_table_name = 'goals' then
    delete from public.goals
     where id = p_record_id
       and user_id = p_user_id;
  elsif p_table_name = 'non_goals' then
    delete from public.non_goals
     where id = p_record_id
       and user_id = p_user_id;
  elsif p_table_name = 'projects' then
    delete from public.projects
     where id = p_record_id
       and user_id = p_user_id;
  elsif p_table_name = 'tasks' then
    delete from public.tasks
     where id = p_record_id
       and user_id = p_user_id;
  elsif p_table_name = 'events' then
    delete from public.events
     where id = p_record_id
       and user_id = p_user_id;
  end if;

  if not found then
    raise exception 'Expected row in public.% (id=%) to be deleted', p_table_name, p_record_id;
  end if;

  return jsonb_build_object(
    'status', 'deleted',
    'id', p_record_id,
    'archive_id', v_archive_id
  );
end;
$$;

revoke all on function public.delete_planning_record(text, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_planning_record(text, uuid, uuid, uuid) to service_role;
