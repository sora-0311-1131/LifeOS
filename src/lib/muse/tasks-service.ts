import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Read-only task listing for Muse (AI assistant). Spec: docs/muse/tasks-api.md.
 *
 * Callers pass a Service Role client (Muse has no user session, so RLS would return nothing).
 * Because Service Role bypasses RLS, this module:
 * - always filters `tasks` by `user_id`, and
 * - drops embedded Project / Goal / Period rows that belong to another user
 *   (a foreign key alone does not guarantee the same owner).
 */

export interface MuseTaskProject {
  id: string;
  title: string;
}

export interface MuseTaskGoal {
  id: string;
  title: string;
}

export interface MuseTaskPeriod {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
}

export interface MuseTask {
  id: string;
  title: string;
  /** DB value as-is (`todo` / `in-progress` / `pending` ...). Never `done`. */
  status: string;
  /** `YYYY-MM-DD`, or null when the task has no deadline. */
  deadline: string | null;
  /** `P0` (highest) / `P1` / `P2`, or null. */
  priority: string | null;
  /** Always null for now: placeholder for a future estimate column. */
  estimated_minutes: null;
  project: MuseTaskProject | null;
  goal: MuseTaskGoal | null;
  /** Every task has a period; null only if it points at another user's period. */
  period: MuseTaskPeriod | null;
}

export type ListOpenTasksResult = { ok: true; tasks: MuseTask[] } | { ok: false };

/** Columns read from `tasks`, with owner-checked embeds. `notes` is intentionally not selected. */
export const MUSE_TASK_SELECT =
  'id, title, status, deadline, priority, ' +
  'project:projects(id, title, user_id), ' +
  'goal:goals(id, title, user_id), ' +
  'period:periods(id, name, start_date, end_date, user_id)';

type EmbeddedRow = Record<string, unknown> | Record<string, unknown>[] | null | undefined;

interface RawTaskRow {
  id: unknown;
  title: unknown;
  status: unknown;
  deadline: unknown;
  priority: unknown;
  project?: EmbeddedRow;
  goal?: EmbeddedRow;
  period?: EmbeddedRow;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Returns the embedded row only when it exists and is owned by `userId`. */
function ownedEmbed(value: EmbeddedRow, userId: string): Record<string, unknown> | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== 'object') return null;
  return row.user_id === userId ? row : null;
}

export function toMuseTask(row: RawTaskRow, userId: string): MuseTask | null {
  const id = asString(row.id);
  const title = asString(row.title);
  const status = asString(row.status);
  if (!id || title === null || !status) return null;

  const project = ownedEmbed(row.project, userId);
  const goal = ownedEmbed(row.goal, userId);
  const period = ownedEmbed(row.period, userId);

  return {
    id,
    title,
    status,
    deadline: asString(row.deadline),
    priority: asString(row.priority),
    estimated_minutes: null,
    project:
      project && asString(project.id)
        ? { id: project.id as string, title: asString(project.title) ?? '' }
        : null,
    goal:
      goal && asString(goal.id) ? { id: goal.id as string, title: asString(goal.title) ?? '' } : null,
    period:
      period && asString(period.id)
        ? {
            id: period.id as string,
            name: asString(period.name) ?? '',
            start_date: asString(period.start_date),
            end_date: asString(period.end_date),
          }
        : null,
  };
}

// A Map (not an object literal) so values such as 'toString' never hit Object.prototype.
const PRIORITY_RANK: ReadonlyMap<string, number> = new Map([
  ['P0', 0],
  ['P1', 1],
  ['P2', 2],
]);

function priorityRank(priority: string | null): number {
  return (priority !== null ? PRIORITY_RANK.get(priority) : undefined) ?? Infinity;
}

/**
 * Sort order: deadline ascending (no deadline last) -> priority P0, P1, P2 (null / unknown last)
 * -> title -> id (for a stable, deterministic order).
 */
export function compareMuseTasks(a: MuseTask, b: MuseTask): number {
  if (a.deadline !== b.deadline) {
    if (a.deadline === null) return 1;
    if (b.deadline === null) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }

  const pa = priorityRank(a.priority);
  const pb = priorityRank(b.priority);
  if (pa !== pb) return pa < pb ? -1 : 1;

  const byTitle = a.title.localeCompare(b.title, 'ja');
  if (byTitle !== 0) return byTitle;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Lists the user's open tasks (everything except `status = 'done'`) across all periods.
 * Errors are reported without any database detail; callers map `{ ok: false }` to a generic 500.
 */
export async function listOpenTasks(
  supabase: SupabaseClient,
  userId: string
): Promise<ListOpenTasksResult> {
  if (!userId) return { ok: false };

  const { data, error } = await supabase
    .from('tasks')
    .select(MUSE_TASK_SELECT)
    .eq('user_id', userId)
    .neq('status', 'done');

  if (error || !Array.isArray(data)) {
    return { ok: false };
  }

  const tasks = (data as unknown as RawTaskRow[])
    .map((row) => toMuseTask(row, userId))
    .filter((task): task is MuseTask => task !== null && task.status !== 'done')
    .sort(compareMuseTasks);

  return { ok: true, tasks };
}
