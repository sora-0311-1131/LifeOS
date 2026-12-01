import type { SupabaseClient } from '@supabase/supabase-js';
import {
  toStudySessionDto,
  type StudySessionDto,
  type StudySessionRow,
} from '@/types/study';
import type { StudyCategorySummary } from './dashboard-service';

const PAGE_SIZE = 500;

export interface EntityStudyTotal {
  total_sec: number;
  session_count: number;
}

export interface StudyEntityTotalsResponse {
  by_task: Record<string, EntityStudyTotal>;
  by_project: Record<string, EntityStudyTotal>;
  by_goal: Record<string, EntityStudyTotal>;
  active_session: StudySessionDto | null;
  categories: StudyCategorySummary[];
}

export type EntityTotalSessionPick = Pick<
  StudySessionRow,
  'task_id' | 'project_id' | 'goal_id' | 'ended_at' | 'duration_sec'
>;

function addDuration(
  record: Record<string, EntityStudyTotal>,
  key: string | null | undefined,
  durationSec: number
) {
  if (!key) return;
  const current = record[key];
  if (current) {
    current.total_sec += durationSec;
    current.session_count += 1;
  } else {
    record[key] = { total_sec: durationSec, session_count: 1 };
  }
}

/**
 * Aggregates completed session durations by task_id, project_id, and goal_id.
 */
export function buildEntityStudyTotals(sessions: EntityTotalSessionPick[]): {
  by_task: Record<string, EntityStudyTotal>;
  by_project: Record<string, EntityStudyTotal>;
  by_goal: Record<string, EntityStudyTotal>;
} {
  const by_task: Record<string, EntityStudyTotal> = {};
  const by_project: Record<string, EntityStudyTotal> = {};
  const by_goal: Record<string, EntityStudyTotal> = {};

  for (const session of sessions) {
    if (session.ended_at === null || session.duration_sec === null || session.duration_sec <= 0) {
      continue;
    }
    addDuration(by_task, session.task_id, session.duration_sec);
    addDuration(by_project, session.project_id, session.duration_sec);
    addDuration(by_goal, session.goal_id, session.duration_sec);
  }

  return { by_task, by_project, by_goal };
}

/**
 * Resolves full Plan x Actual bindings for a Task, inheriting `goalId` from its parent Project
 * when the Task itself does not specify `goalId`.
 */
export function resolveTaskStudyBindings(
  task: { id: string; projectId?: string; goalId?: string },
  projects: Array<{ id: string; goalId?: string }>
): { taskId: string; projectId: string | null; goalId: string | null } {
  const projectId = task.projectId ?? null;
  let goalId = task.goalId ?? null;
  if (!goalId && projectId) {
    const parentProject = projects.find((p) => p.id === projectId);
    goalId = parentProject?.goalId ?? null;
  }
  return {
    taskId: task.id,
    projectId,
    goalId,
  };
}

export async function getStudyEntityTotals(
  supabase: SupabaseClient,
  userId: string
): Promise<StudyEntityTotalsResponse> {
  const [categoriesRes, activeRes] = await Promise.all([
    supabase
      .from('study_categories')
      .select('id, name, color, sort_order, is_archived')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('study_sessions')
      .select('*')
      .eq('user_id', userId)
      .is('ended_at', null)
      .maybeSingle(),
  ]);

  if (categoriesRes.error || activeRes.error) {
    throw new Error('Failed to load study metadata for entity totals.');
  }

  const categories = (categoriesRes.data ?? []) as StudyCategorySummary[];
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  const activeRow = (activeRes.data as StudySessionRow | null) ?? null;
  const active_session = activeRow
    ? toStudySessionDto(
        activeRow,
        categoryMap.get(activeRow.category_id) ?? { name: 'Unknown', color: '#6B7280' }
      )
    : null;

  const linkedSessions: EntityTotalSessionPick[] = [];
  let lastId: string | null = null;

  while (true) {
    let query = supabase
      .from('study_sessions')
      .select('id, task_id, project_id, goal_id, ended_at, duration_sec')
      .eq('user_id', userId)
      .not('ended_at', 'is', null)
      .gt('duration_sec', 0)
      .or('task_id.not.is.null,project_id.not.is.null,goal_id.not.is.null')
      .order('id', { ascending: true })
      .limit(PAGE_SIZE);

    if (lastId !== null) {
      query = query.gt('id', lastId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error('Failed to load linked study sessions.');
    }

    const batch = (data ?? []) as Array<EntityTotalSessionPick & { id: string }>;
    if (batch.length === 0) {
      break;
    }

    linkedSessions.push(...batch);
    lastId = batch[batch.length - 1].id;
    if (batch.length < PAGE_SIZE) {
      break;
    }
  }

  const totals = buildEntityStudyTotals(linkedSessions);

  return {
    ...totals,
    active_session,
    categories,
  };
}
