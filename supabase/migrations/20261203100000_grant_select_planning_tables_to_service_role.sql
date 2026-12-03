-- Grant read access on the planning tables to service_role.
--
-- In production, service_role only had REFERENCES / TRIGGER / TRUNCATE on these tables
-- (no SELECT), so server-side reads with the Service Role client failed:
-- - GET /api/muse/tasks (docs/muse/tasks-api.md) returned 500
-- - Bearer-authenticated Study APIs that read `projects` (entity totals) would also fail
--
-- Only SELECT is granted: these server paths are read-only. anon / authenticated
-- privileges and RLS policies are unchanged. Service Role code must still filter by
-- user_id (docs/operations.md §3).

grant select on table public.tasks to service_role;
grant select on table public.projects to service_role;
grant select on table public.goals to service_role;
grant select on table public.periods to service_role;
