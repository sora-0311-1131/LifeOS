import type { SupabaseClient } from '@supabase/supabase-js';
import type { ExtendedStatus, Priority } from '@/types';
import { verifyOwnedReference, type PlanningReferenceTable } from './ownership';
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
 * Service layer and task-specific input validation for `/api/planning/tasks`.
 * Spec: docs/planning-api/spec.md §5, §6, §7, §8, §9.
 */

export const TASK_SELECT_COLUMNS =
  'id, period_id, project_id, goal_id, title, deadline, priority, notes, status';

export const TASK_ALLOWED_FIELDS = [
  'period_id',
  'project_id',
  'goal_id',
  'title',
  'deadline',
  'priority',
  'notes',
  'status',
] as const;

export const TASK_ALLOWED_QUERY_PARAMS = ['period_id', 'project_id', 'goal_id', 'status'] as const;

export interface PlanningTask {
  id: string;
  period_id: string;
  project_id: string | null;
  goal_id: string | null;
  title: string;
  deadline: string | null;
  priority: Priority | null;
  notes: string | null;
  status: ExtendedStatus;
}

export interface TaskListFilters {
  period_id?: string;
  project_id?: string;
  goal_id?: string;
  statuses?: ExtendedStatus[];
}

export interface CreateTaskInput {
  period_id: string;
  project_id: string | null;
  goal_id: string | null;
  title: string;
  deadline: string | null;
  priority: Priority | null;
  notes: string | null;
  status: ExtendedStatus;
}

export interface PatchTaskInput {
  period_id?: string;
  project_id?: string | null;
  goal_id?: string | null;
  title?: string;
  deadline?: string | null;
  priority?: Priority | null;
  notes?: string | null;
  status?: ExtendedStatus;
}

export type ListTasksResult =
  | { ok: true; tasks: PlanningTask[] }
  | { ok: false; kind: 'internal' };

export type GetTaskResult =
  | { ok: true; task: PlanningTask }
  | { ok: false; kind: 'not_found' | 'internal' };

export type CreateTaskResult =
  | { ok: true; task: PlanningTask }
  | { ok: false; kind: 'bad_request'; details: ValidationDetail[] }
  | { ok: false; kind: 'internal' };

export type UpdateTaskResult =
  | { ok: true; task: PlanningTask }
  | { ok: false; kind: 'bad_request'; details: ValidationDetail[] }
  | { ok: false; kind: 'not_found' | 'internal' };

export type DeleteTaskResult =
  | { ok: true; deleted: { id: string; archive_id: string } }
  | { ok: false; kind: 'not_found' | 'internal' };

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function toPlanningTask(row: Record<string, unknown>): PlanningTask {
  return {
    id: row.id as string,
    period_id: row.period_id as string,
    project_id: (row.project_id as string | null | undefined) ?? null,
    goal_id: (row.goal_id as string | null | undefined) ?? null,
    title: row.title as string,
    deadline: (row.deadline as string | null | undefined) ?? null,
    priority: (row.priority as Priority | null | undefined) ?? null,
    notes: (row.notes as string | null | undefined) ?? null,
    status: row.status as ExtendedStatus,
  };
}

/**
 * Validates `GET /api/planning/tasks` query parameters.
 */
export function validateTaskListQuery(
  searchParams: URLSearchParams
): ValidationResult<TaskListFilters> {
  const parsed = parseQueryParams(searchParams, TASK_ALLOWED_QUERY_PARAMS);
  if (!parsed.ok) {
    return parsed;
  }

  const { params } = parsed;
  const details: ValidationDetail[] = [];
  const filters: TaskListFilters = {};

  for (const key of ['period_id', 'project_id', 'goal_id'] as const) {
    if (hasOwn(params, key)) {
      const check = validateUuidField(params[key], key);
      if (!check.ok) {
        details.push(...check.details);
      } else {
        filters[key] = check.value;
      }
    }
  }

  if (hasOwn(params, 'status')) {
    const statusCheck = parseStatusFilter(params.status, true);
    if (!statusCheck.ok) {
      details.push(...statusCheck.details);
    } else {
      filters.statuses = statusCheck.value;
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return { ok: true, value: filters };
}

/**
 * Validates `POST /api/planning/tasks` payload.
 * Applies defaults: `status = 'todo'` (never DB default `'To Do'`), optional fields = `null`.
 */
export function validateCreateTaskInput(
  body: Record<string, unknown>
): ValidationResult<CreateTaskInput> {
  const details: ValidationDetail[] = rejectUnknownFields(body, TASK_ALLOWED_FIELDS);

  let periodId = '';
  if (!hasOwn(body, 'period_id')) {
    details.push({ field: 'period_id', message: 'period_id is required' });
  } else {
    const res = validateUuidField(body.period_id, 'period_id');
    if (!res.ok) details.push(...res.details);
    else periodId = res.value;
  }

  let title = '';
  if (!hasOwn(body, 'title')) {
    details.push({ field: 'title', message: 'title is required' });
  } else {
    const res = validateTitleOrName(body.title, 'title');
    if (!res.ok) details.push(...res.details);
    else title = res.value;
  }

  let projectId: string | null = null;
  if (hasOwn(body, 'project_id')) {
    const res = validateUuidField(body.project_id, 'project_id', { nullable: true });
    if (!res.ok) details.push(...res.details);
    else projectId = res.value;
  }

  let goalId: string | null = null;
  if (hasOwn(body, 'goal_id')) {
    const res = validateUuidField(body.goal_id, 'goal_id', { nullable: true });
    if (!res.ok) details.push(...res.details);
    else goalId = res.value;
  }

  let deadline: string | null = null;
  if (hasOwn(body, 'deadline')) {
    const res = validateDateString(body.deadline, 'deadline', { nullable: true });
    if (!res.ok) details.push(...res.details);
    else deadline = res.value;
  }

  let priority: Priority | null = null;
  if (hasOwn(body, 'priority')) {
    const res = validatePriority(body.priority);
    if (!res.ok) details.push(...res.details);
    else priority = res.value;
  }

  let notes: string | null = null;
  if (hasOwn(body, 'notes')) {
    const res = validateNotes(body.notes);
    if (!res.ok) details.push(...res.details);
    else notes = res.value;
  }

  let status: ExtendedStatus = 'todo';
  if (hasOwn(body, 'status')) {
    const res = validateStatus(body.status, true);
    if (!res.ok) details.push(...res.details);
    else status = res.value;
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return {
    ok: true,
    value: {
      period_id: periodId,
      project_id: projectId,
      goal_id: goalId,
      title,
      deadline,
      priority,
      notes,
      status,
    },
  };
}

/**
 * Validates `PATCH /api/planning/tasks/[id]` payload.
 * Rejects empty bodies, unknown fields, and `null` for non-nullable fields (`period_id`, `title`, `status`).
 */
export function validatePatchTaskInput(
  body: Record<string, unknown>
): ValidationResult<PatchTaskInput> {
  const nonEmpty = requireNonEmptyPatch(body);
  if (!nonEmpty.ok) {
    return nonEmpty;
  }

  const details: ValidationDetail[] = rejectUnknownFields(body, TASK_ALLOWED_FIELDS);
  const patch: PatchTaskInput = {};

  if (hasOwn(body, 'period_id')) {
    const res = validateUuidField(body.period_id, 'period_id');
    if (!res.ok) details.push(...res.details);
    else patch.period_id = res.value;
  }

  if (hasOwn(body, 'project_id')) {
    const res = validateUuidField(body.project_id, 'project_id', { nullable: true });
    if (!res.ok) details.push(...res.details);
    else patch.project_id = res.value;
  }

  if (hasOwn(body, 'goal_id')) {
    const res = validateUuidField(body.goal_id, 'goal_id', { nullable: true });
    if (!res.ok) details.push(...res.details);
    else patch.goal_id = res.value;
  }

  if (hasOwn(body, 'title')) {
    const res = validateTitleOrName(body.title, 'title');
    if (!res.ok) details.push(...res.details);
    else patch.title = res.value;
  }

  if (hasOwn(body, 'deadline')) {
    const res = validateDateString(body.deadline, 'deadline', { nullable: true });
    if (!res.ok) details.push(...res.details);
    else patch.deadline = res.value;
  }

  if (hasOwn(body, 'priority')) {
    const res = validatePriority(body.priority);
    if (!res.ok) details.push(...res.details);
    else patch.priority = res.value;
  }

  if (hasOwn(body, 'notes')) {
    const res = validateNotes(body.notes);
    if (!res.ok) details.push(...res.details);
    else patch.notes = res.value;
  }

  if (hasOwn(body, 'status')) {
    const res = validateStatus(body.status, true);
    if (!res.ok) details.push(...res.details);
    else patch.status = res.value;
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return { ok: true, value: patch };
}

async function verifyTaskReferences(
  supabase: SupabaseClient,
  userId: string,
  refs: { period_id?: string; project_id?: string | null; goal_id?: string | null }
): Promise<
  | { ok: true }
  | { ok: false; kind: 'bad_request'; details: ValidationDetail[] }
  | { ok: false; kind: 'internal' }
> {
  const checks: Array<{
    field: 'period_id' | 'project_id' | 'goal_id';
    table: PlanningReferenceTable;
    id: string;
  }> = [];

  if (refs.period_id !== undefined) {
    checks.push({ field: 'period_id', table: 'periods', id: refs.period_id });
  }
  if (typeof refs.project_id === 'string') {
    checks.push({ field: 'project_id', table: 'projects', id: refs.project_id });
  }
  if (typeof refs.goal_id === 'string') {
    checks.push({ field: 'goal_id', table: 'goals', id: refs.goal_id });
  }

  if (checks.length === 0) {
    return { ok: true };
  }

  const results = await Promise.all(
    checks.map(async (check) => ({
      field: check.field,
      result: await verifyOwnedReference(supabase, check.table, check.id, userId),
    }))
  );

  const missingDetails: ValidationDetail[] = [];
  for (const { field, result } of results) {
    if (!result.ok) {
      logPlanningError(`Failed to verify ${field} ownership`);
      return { ok: false, kind: 'internal' };
    }
    if (!result.exists) {
      missingDetails.push({ field, message: `Referenced ${field} does not exist` });
    }
  }

  if (missingDetails.length > 0) {
    return { ok: false, kind: 'bad_request', details: missingDetails };
  }

  return { ok: true };
}

/**
 * Lists the user's tasks with optional filters, sorted by deadline -> priority -> title -> id.
 */
export async function listTasks(
  supabase: SupabaseClient,
  userId: string,
  filters: TaskListFilters
): Promise<ListTasksResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }

  let query = supabase.from('tasks').select(TASK_SELECT_COLUMNS).eq('user_id', userId);

  if (filters.period_id) {
    query = query.eq('period_id', filters.period_id);
  }
  if (filters.project_id) {
    query = query.eq('project_id', filters.project_id);
  }
  if (filters.goal_id) {
    query = query.eq('goal_id', filters.goal_id);
  }
  if (filters.statuses && filters.statuses.length > 0) {
    query = query.in('status', filters.statuses);
  }

  const { data, error } = await query;
  if (error || !Array.isArray(data)) {
    logPlanningError('Failed to list tasks');
    return { ok: false, kind: 'internal' };
  }

  const tasks = (data as unknown as Record<string, unknown>[])
    .map(toPlanningTask)
    .sort(compareByDeadlinePriorityTitleId);

  return { ok: true, tasks };
}

/**
 * Fetches a single task owned by `userId`.
 */
export async function getTaskById(
  supabase: SupabaseClient,
  userId: string,
  id: string
): Promise<GetTaskResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }
  if (!isValidUuid(id)) {
    return { ok: false, kind: 'not_found' };
  }

  const { data, error } = await supabase
    .from('tasks')
    .select(TASK_SELECT_COLUMNS)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to fetch task');
    return { ok: false, kind: 'internal' };
  }
  if (!data) {
    return { ok: false, kind: 'not_found' };
  }

  return { ok: true, task: toPlanningTask(data as unknown as Record<string, unknown>) };
}

/**
 * Creates a task after verifying ownership of `period_id`, `project_id`, and `goal_id`.
 */
export async function createTask(
  supabase: SupabaseClient,
  userId: string,
  input: CreateTaskInput
): Promise<CreateTaskResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }

  const refCheck = await verifyTaskReferences(supabase, userId, {
    period_id: input.period_id,
    project_id: input.project_id,
    goal_id: input.goal_id,
  });
  if (!refCheck.ok) {
    return refCheck;
  }

  const { data, error } = await supabase
    .from('tasks')
    .insert({
      user_id: userId,
      period_id: input.period_id,
      project_id: input.project_id,
      goal_id: input.goal_id,
      title: input.title,
      deadline: input.deadline,
      priority: input.priority,
      notes: input.notes,
      status: input.status,
    })
    .select(TASK_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    logPlanningError('Failed to create task');
    return { ok: false, kind: 'internal' };
  }

  return { ok: true, task: toPlanningTask(data as unknown as Record<string, unknown>) };
}

/**
 * Partially updates a task owned by `userId` after verifying any provided non-null references.
 */
export async function updateTask(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  patch: PatchTaskInput
): Promise<UpdateTaskResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }
  if (!isValidUuid(id)) {
    return { ok: false, kind: 'not_found' };
  }

  const refCheck = await verifyTaskReferences(supabase, userId, {
    period_id: patch.period_id,
    project_id: patch.project_id,
    goal_id: patch.goal_id,
  });
  if (!refCheck.ok) {
    return refCheck;
  }

  const { data, error } = await supabase
    .from('tasks')
    .update(patch)
    .eq('id', id)
    .eq('user_id', userId)
    .select(TASK_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to update task');
    return { ok: false, kind: 'internal' };
  }
  if (!data) {
    return { ok: false, kind: 'not_found' };
  }

  return { ok: true, task: toPlanningTask(data as unknown as Record<string, unknown>) };
}

/**
 * Archives and deletes a task via the transactional `delete_planning_record` RPC.
 */
export async function deleteTask(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  tokenId: string | null
): Promise<DeleteTaskResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }
  if (!isValidUuid(id)) {
    return { ok: false, kind: 'not_found' };
  }

  const { data, error } = await supabase.rpc('delete_planning_record', {
    p_table_name: 'tasks',
    p_record_id: id,
    p_user_id: userId,
    p_token_id: tokenId,
  });

  if (error) {
    logPlanningError('Failed to delete task');
    return { ok: false, kind: 'internal' };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    logPlanningError('Unexpected delete_planning_record response');
    return { ok: false, kind: 'internal' };
  }

  const result = data as Record<string, unknown>;
  if (result.status === 'not_found') {
    return { ok: false, kind: 'not_found' };
  }

  if (
    result.status === 'deleted' &&
    typeof result.id === 'string' &&
    typeof result.archive_id === 'string'
  ) {
    return {
      ok: true,
      deleted: {
        id: result.id,
        archive_id: result.archive_id,
      },
    };
  }

  logPlanningError('Unexpected delete_planning_record response');
  return { ok: false, kind: 'internal' };
}
