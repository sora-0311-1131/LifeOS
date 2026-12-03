import type { SupabaseClient } from '@supabase/supabase-js';
import type { EntityStatus, Priority } from '@/types';
import { verifyOwnedReference } from './ownership';
import { logPlanningError, type ValidationDetail } from './responses';
import { compareByDeadlinePriorityTitleId } from './sort';
import {
  isValidUuid,
  parseQueryParams,
  parseStatusFilter,
  rejectUnknownFields,
  requireNonEmptyPatch,
  validateDateString,
  validateNotes,
  validatePriority,
  validateStatus,
  validateTitleOrName,
  validateUuidField,
  type ValidationResult,
} from './validation';

/**
 * Service and validation layer for `/api/planning/goals`.
 * Spec: docs/planning-api/spec.md §5–§9.
 */

export const GOAL_SELECT_COLUMNS = 'id, period_id, title, deadline, priority, notes, status';

export const GOAL_ALLOWED_FIELDS = [
  'period_id',
  'title',
  'deadline',
  'priority',
  'notes',
  'status',
] as const;

export const GOAL_LIST_QUERY_PARAMS = ['period_id', 'status'] as const;

export interface PlanningGoal {
  id: string;
  period_id: string;
  title: string;
  deadline: string | null;
  priority: Priority | null;
  notes: string | null;
  status: EntityStatus;
}

export interface ListGoalsFilters {
  period_id?: string;
  status?: EntityStatus[];
}

export interface CreateGoalInput {
  period_id: string;
  title: string;
  deadline: string | null;
  priority: Priority | null;
  notes: string | null;
  status: EntityStatus;
}

export interface UpdateGoalInput {
  period_id?: string;
  title?: string;
  deadline?: string | null;
  priority?: Priority | null;
  notes?: string | null;
  status?: EntityStatus;
}

export interface DeletedGoalRecord {
  id: string;
  archive_id: string;
}

export type ListGoalsResult =
  | { ok: true; goals: PlanningGoal[] }
  | { ok: false; status: 500 };

export type GetGoalResult =
  | { ok: true; goal: PlanningGoal }
  | { ok: false; status: 404 | 500 };

export type CreateGoalResult =
  | { ok: true; goal: PlanningGoal }
  | { ok: false; status: 400; details: ValidationDetail[] }
  | { ok: false; status: 500 };

export type UpdateGoalResult =
  | { ok: true; goal: PlanningGoal }
  | { ok: false; status: 400; details: ValidationDetail[] }
  | { ok: false; status: 404 | 500 };

export type DeleteGoalResult =
  | { ok: true; deleted: DeletedGoalRecord }
  | { ok: false; status: 404 | 500 };

export function toPlanningGoal(row: unknown): PlanningGoal | null {
  if (!row || typeof row !== 'object') {
    return null;
  }

  const record = row as Record<string, unknown>;
  const id = typeof record.id === 'string' ? record.id : null;
  const periodId = typeof record.period_id === 'string' ? record.period_id : null;
  const title = typeof record.title === 'string' ? record.title : null;
  const status = typeof record.status === 'string' ? (record.status as EntityStatus) : null;

  if (!id || !periodId || title === null || !status) {
    return null;
  }

  return {
    id,
    period_id: periodId,
    title,
    deadline: typeof record.deadline === 'string' ? record.deadline : null,
    priority: typeof record.priority === 'string' ? (record.priority as Priority) : null,
    notes: typeof record.notes === 'string' ? record.notes : null,
    status,
  };
}

export function validateListGoalsQuery(
  searchParams: URLSearchParams
): ValidationResult<ListGoalsFilters> {
  const parsed = parseQueryParams(searchParams, GOAL_LIST_QUERY_PARAMS);
  if (!parsed.ok) {
    return parsed;
  }

  const details: ValidationDetail[] = [];
  const filters: ListGoalsFilters = {};

  if (parsed.params.period_id !== undefined) {
    const periodCheck = validateUuidField(parsed.params.period_id, 'period_id');
    if (!periodCheck.ok) {
      details.push(...periodCheck.details);
    } else {
      filters.period_id = periodCheck.value;
    }
  }

  if (parsed.params.status !== undefined) {
    const statusCheck = parseStatusFilter(parsed.params.status, false);
    if (!statusCheck.ok) {
      details.push(...statusCheck.details);
    } else {
      filters.status = statusCheck.value;
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return { ok: true, value: filters };
}

export function validateCreateGoalBody(
  body: Record<string, unknown>
): ValidationResult<CreateGoalInput> {
  const details: ValidationDetail[] = rejectUnknownFields(body, GOAL_ALLOWED_FIELDS);

  let periodId = '';
  if (body.period_id === undefined) {
    details.push({ field: 'period_id', message: 'period_id is required' });
  } else {
    const check = validateUuidField(body.period_id, 'period_id');
    if (!check.ok) {
      details.push(...check.details);
    } else {
      periodId = check.value;
    }
  }

  let title = '';
  if (body.title === undefined) {
    details.push({ field: 'title', message: 'title is required' });
  } else {
    const check = validateTitleOrName(body.title, 'title');
    if (!check.ok) {
      details.push(...check.details);
    } else {
      title = check.value;
    }
  }

  let deadline: string | null = null;
  if (body.deadline !== undefined) {
    const check = validateDateString(body.deadline, 'deadline', { nullable: true });
    if (!check.ok) {
      details.push(...check.details);
    } else {
      deadline = check.value;
    }
  }

  let priority: Priority | null = null;
  if (body.priority !== undefined) {
    const check = validatePriority(body.priority);
    if (!check.ok) {
      details.push(...check.details);
    } else {
      priority = check.value;
    }
  }

  let notes: string | null = null;
  if (body.notes !== undefined) {
    const check = validateNotes(body.notes);
    if (!check.ok) {
      details.push(...check.details);
    } else {
      notes = check.value;
    }
  }

  let status: EntityStatus = 'todo';
  if (body.status !== undefined) {
    const check = validateStatus(body.status, false);
    if (!check.ok) {
      details.push(...check.details);
    } else {
      status = check.value;
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return {
    ok: true,
    value: {
      period_id: periodId,
      title,
      deadline,
      priority,
      notes,
      status,
    },
  };
}

export function validateUpdateGoalBody(
  body: Record<string, unknown>
): ValidationResult<UpdateGoalInput> {
  const nonEmpty = requireNonEmptyPatch(body);
  if (!nonEmpty.ok) {
    return nonEmpty;
  }

  const details: ValidationDetail[] = rejectUnknownFields(body, GOAL_ALLOWED_FIELDS);
  const input: UpdateGoalInput = {};

  if (body.period_id !== undefined) {
    const check = validateUuidField(body.period_id, 'period_id');
    if (!check.ok) {
      details.push(...check.details);
    } else {
      input.period_id = check.value;
    }
  }

  if (body.title !== undefined) {
    const check = validateTitleOrName(body.title, 'title');
    if (!check.ok) {
      details.push(...check.details);
    } else {
      input.title = check.value;
    }
  }

  if (body.deadline !== undefined) {
    const check = validateDateString(body.deadline, 'deadline', { nullable: true });
    if (!check.ok) {
      details.push(...check.details);
    } else {
      input.deadline = check.value;
    }
  }

  if (body.priority !== undefined) {
    const check = validatePriority(body.priority);
    if (!check.ok) {
      details.push(...check.details);
    } else {
      input.priority = check.value;
    }
  }

  if (body.notes !== undefined) {
    const check = validateNotes(body.notes);
    if (!check.ok) {
      details.push(...check.details);
    } else {
      input.notes = check.value;
    }
  }

  if (body.status !== undefined) {
    const check = validateStatus(body.status, false);
    if (!check.ok) {
      details.push(...check.details);
    } else {
      input.status = check.value;
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return { ok: true, value: input };
}

export async function listGoals(
  supabase: SupabaseClient,
  userId: string,
  filters: ListGoalsFilters = {}
): Promise<ListGoalsResult> {
  if (!userId) {
    return { ok: false, status: 500 };
  }

  let query = supabase.from('goals').select(GOAL_SELECT_COLUMNS).eq('user_id', userId);

  if (filters.period_id) {
    query = query.eq('period_id', filters.period_id);
  }
  if (filters.status && filters.status.length > 0) {
    query = query.in('status', filters.status);
  }

  const { data, error } = await query;

  if (error || !Array.isArray(data)) {
    logPlanningError('Failed to list goals', error ?? undefined);
    return { ok: false, status: 500 };
  }

  const goals = data
    .map((row) => toPlanningGoal(row))
    .filter((goal): goal is PlanningGoal => goal !== null)
    .sort(compareByDeadlinePriorityTitleId);

  return { ok: true, goals };
}

export async function getGoalById(
  supabase: SupabaseClient,
  userId: string,
  id: string
): Promise<GetGoalResult> {
  if (!userId) {
    return { ok: false, status: 500 };
  }

  if (!isValidUuid(id)) {
    return { ok: false, status: 404 };
  }

  const { data, error } = await supabase
    .from('goals')
    .select(GOAL_SELECT_COLUMNS)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to fetch goal', error);
    return { ok: false, status: 500 };
  }

  if (!data) {
    return { ok: false, status: 404 };
  }

  const goal = toPlanningGoal(data);
  if (!goal) {
    logPlanningError('Invalid goal row shape');
    return { ok: false, status: 500 };
  }

  return { ok: true, goal };
}

export async function createGoal(
  supabase: SupabaseClient,
  userId: string,
  input: CreateGoalInput
): Promise<CreateGoalResult> {
  if (!userId) {
    return { ok: false, status: 500 };
  }

  const ownership = await verifyOwnedReference(supabase, 'periods', input.period_id, userId);
  if (!ownership.ok) {
    logPlanningError('Failed to verify goal period ownership');
    return { ok: false, status: 500 };
  }
  if (!ownership.exists) {
    return {
      ok: false,
      status: 400,
      details: [{ field: 'period_id', message: 'period_id does not reference an owned period' }],
    };
  }

  const { data, error } = await supabase
    .from('goals')
    .insert({
      user_id: userId,
      period_id: input.period_id,
      title: input.title,
      deadline: input.deadline,
      priority: input.priority,
      notes: input.notes,
      status: input.status,
    })
    .select(GOAL_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    logPlanningError('Failed to create goal', error ?? undefined);
    return { ok: false, status: 500 };
  }

  const goal = toPlanningGoal(data);
  if (!goal) {
    logPlanningError('Invalid created goal row shape');
    return { ok: false, status: 500 };
  }

  return { ok: true, goal };
}

export async function updateGoal(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  input: UpdateGoalInput
): Promise<UpdateGoalResult> {
  if (!userId) {
    return { ok: false, status: 500 };
  }

  if (!isValidUuid(id)) {
    return { ok: false, status: 404 };
  }

  const updates: Record<string, unknown> = {};
  if (input.period_id !== undefined) updates.period_id = input.period_id;
  if (input.title !== undefined) updates.title = input.title;
  if (input.deadline !== undefined) updates.deadline = input.deadline;
  if (input.priority !== undefined) updates.priority = input.priority;
  if (input.notes !== undefined) updates.notes = input.notes;
  if (input.status !== undefined) updates.status = input.status;

  if (Object.keys(updates).length === 0) {
    return {
      ok: false,
      status: 400,
      details: [{ field: 'body', message: 'At least one updatable field is required' }],
    };
  }

  if (input.period_id !== undefined) {
    const ownership = await verifyOwnedReference(supabase, 'periods', input.period_id, userId);
    if (!ownership.ok) {
      logPlanningError('Failed to verify goal period ownership');
      return { ok: false, status: 500 };
    }
    if (!ownership.exists) {
      return {
        ok: false,
        status: 400,
        details: [{ field: 'period_id', message: 'period_id does not reference an owned period' }],
      };
    }
  }

  const { data, error } = await supabase
    .from('goals')
    .update(updates)
    .eq('id', id)
    .eq('user_id', userId)
    .select(GOAL_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to update goal', error);
    return { ok: false, status: 500 };
  }

  if (!data) {
    return { ok: false, status: 404 };
  }

  const goal = toPlanningGoal(data);
  if (!goal) {
    logPlanningError('Invalid updated goal row shape');
    return { ok: false, status: 500 };
  }

  return { ok: true, goal };
}

export async function deleteGoal(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  tokenId: string | null
): Promise<DeleteGoalResult> {
  if (!userId) {
    return { ok: false, status: 500 };
  }

  if (!isValidUuid(id)) {
    return { ok: false, status: 404 };
  }

  const { data, error } = await supabase.rpc('delete_planning_record', {
    p_table_name: 'goals',
    p_record_id: id,
    p_user_id: userId,
    p_token_id: tokenId,
  });

  if (error) {
    logPlanningError('Failed to delete goal', error);
    return { ok: false, status: 500 };
  }

  if (!data || typeof data !== 'object') {
    logPlanningError('Unexpected delete_planning_record response');
    return { ok: false, status: 500 };
  }

  const payload = data as Record<string, unknown>;
  if (payload.status === 'not_found') {
    return { ok: false, status: 404 };
  }

  if (
    payload.status === 'deleted' &&
    typeof payload.id === 'string' &&
    typeof payload.archive_id === 'string'
  ) {
    return {
      ok: true,
      deleted: {
        id: payload.id,
        archive_id: payload.archive_id,
      },
    };
  }

  logPlanningError('Unexpected delete_planning_record status');
  return { ok: false, status: 500 };
}
