import type { SupabaseClient } from '@supabase/supabase-js';
import type { ExtendedStatus, Priority } from '@/types';
import { verifyOwnedReference } from './ownership';
import type { ValidationDetail } from './responses';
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
 * Service layer and input validation for `/api/planning/projects`.
 * Spec: docs/planning-api/spec.md §5, §6, §7, §8, §9.
 */

export const PROJECT_SELECT_COLUMNS =
  'id, period_id, goal_id, title, deadline, priority, notes, status' as const;

export const PROJECT_ALLOWED_FIELDS = [
  'period_id',
  'goal_id',
  'title',
  'deadline',
  'priority',
  'notes',
  'status',
] as const;

export const PROJECT_LIST_QUERY_PARAMS = ['period_id', 'goal_id', 'status'] as const;

export interface ProjectRecord {
  id: string;
  period_id: string;
  goal_id: string | null;
  title: string;
  deadline: string | null;
  priority: Priority | null;
  notes: string | null;
  status: ExtendedStatus;
}

export interface ListProjectsFilter {
  periodId?: string;
  goalId?: string;
  statuses?: ExtendedStatus[];
}

export interface CreateProjectInput {
  period_id: string;
  goal_id: string | null;
  title: string;
  deadline: string | null;
  priority: Priority | null;
  notes: string | null;
  status: ExtendedStatus;
}

export interface UpdateProjectInput {
  period_id?: string;
  goal_id?: string | null;
  title?: string;
  deadline?: string | null;
  priority?: Priority | null;
  notes?: string | null;
  status?: ExtendedStatus;
}

export interface DeletedProjectRecord {
  id: string;
  archive_id: string;
}

export type ListProjectsResult =
  | { ok: true; projects: ProjectRecord[] }
  | { ok: false; kind: 'internal'; cause?: unknown };

export type GetProjectResult =
  | { ok: true; project: ProjectRecord }
  | { ok: false; kind: 'not_found' }
  | { ok: false; kind: 'internal'; cause?: unknown };

export type CreateProjectResult =
  | { ok: true; project: ProjectRecord }
  | { ok: false; kind: 'bad_request'; details: ValidationDetail[] }
  | { ok: false; kind: 'internal'; cause?: unknown };

export type UpdateProjectResult =
  | { ok: true; project: ProjectRecord }
  | { ok: false; kind: 'bad_request'; details: ValidationDetail[] }
  | { ok: false; kind: 'not_found' }
  | { ok: false; kind: 'internal'; cause?: unknown };

export type DeleteProjectResult =
  | { ok: true; deleted: DeletedProjectRecord }
  | { ok: false; kind: 'not_found' }
  | { ok: false; kind: 'internal'; cause?: unknown };

function toProjectRecord(row: Record<string, unknown>): ProjectRecord {
  return {
    id: row.id as string,
    period_id: row.period_id as string,
    goal_id: (row.goal_id as string | null | undefined) ?? null,
    title: row.title as string,
    deadline: (row.deadline as string | null | undefined) ?? null,
    priority: (row.priority as Priority | null | undefined) ?? null,
    notes: (row.notes as string | null | undefined) ?? null,
    status: row.status as ExtendedStatus,
  };
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key) && obj[key] !== undefined;
}

/**
 * Validates `GET /api/planning/projects` query parameters (`period_id`, `goal_id`, `status`).
 */
export function validateListProjectsQuery(
  searchParams: URLSearchParams
): ValidationResult<ListProjectsFilter> {
  const parsed = parseQueryParams(searchParams, PROJECT_LIST_QUERY_PARAMS);
  if (!parsed.ok) {
    return { ok: false, details: parsed.details };
  }

  const { params } = parsed;
  const details: ValidationDetail[] = [];
  const filter: ListProjectsFilter = {};

  if (params.period_id !== undefined) {
    const check = validateUuidField(params.period_id, 'period_id');
    if (!check.ok) {
      details.push(...check.details);
    } else {
      filter.periodId = check.value;
    }
  }

  if (params.goal_id !== undefined) {
    const check = validateUuidField(params.goal_id, 'goal_id');
    if (!check.ok) {
      details.push(...check.details);
    } else {
      filter.goalId = check.value;
    }
  }

  if (params.status !== undefined) {
    const check = parseStatusFilter(params.status, true);
    if (!check.ok) {
      details.push(...check.details);
    } else {
      filter.statuses = check.value;
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return { ok: true, value: filter };
}

/**
 * Validates the JSON body for `POST /api/planning/projects`.
 */
export function validateCreateProjectInput(
  body: Record<string, unknown>
): ValidationResult<CreateProjectInput> {
  const details: ValidationDetail[] = rejectUnknownFields(body, PROJECT_ALLOWED_FIELDS);

  let periodId = '';
  if (!hasOwn(body, 'period_id')) {
    details.push({ field: 'period_id', message: 'period_id is required' });
  } else {
    const check = validateUuidField(body.period_id, 'period_id');
    if (!check.ok) details.push(...check.details);
    else periodId = check.value;
  }

  let title = '';
  if (!hasOwn(body, 'title')) {
    details.push({ field: 'title', message: 'title is required' });
  } else {
    const check = validateTitleOrName(body.title, 'title');
    if (!check.ok) details.push(...check.details);
    else title = check.value;
  }

  let goalId: string | null = null;
  if (hasOwn(body, 'goal_id')) {
    const check = validateUuidField(body.goal_id, 'goal_id', { nullable: true });
    if (!check.ok) details.push(...check.details);
    else goalId = check.value;
  }

  let deadline: string | null = null;
  if (hasOwn(body, 'deadline')) {
    const check = validateDateString(body.deadline, 'deadline', { nullable: true });
    if (!check.ok) details.push(...check.details);
    else deadline = check.value;
  }

  let priority: Priority | null = null;
  if (hasOwn(body, 'priority')) {
    const check = validatePriority(body.priority);
    if (!check.ok) details.push(...check.details);
    else priority = check.value;
  }

  let notes: string | null = null;
  if (hasOwn(body, 'notes')) {
    const check = validateNotes(body.notes);
    if (!check.ok) details.push(...check.details);
    else notes = check.value;
  }

  let status: ExtendedStatus = 'todo';
  if (hasOwn(body, 'status')) {
    const check = validateStatus(body.status, true);
    if (!check.ok) details.push(...check.details);
    else status = check.value;
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return {
    ok: true,
    value: {
      period_id: periodId,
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
 * Validates the JSON body for `PATCH /api/planning/projects/[id]`.
 */
export function validateUpdateProjectInput(
  body: Record<string, unknown>
): ValidationResult<UpdateProjectInput> {
  const nonEmpty = requireNonEmptyPatch(body);
  if (!nonEmpty.ok) {
    return nonEmpty;
  }

  const details: ValidationDetail[] = rejectUnknownFields(body, PROJECT_ALLOWED_FIELDS);
  const patch: UpdateProjectInput = {};

  if (hasOwn(body, 'period_id')) {
    const check = validateUuidField(body.period_id, 'period_id');
    if (!check.ok) details.push(...check.details);
    else patch.period_id = check.value;
  }

  if (hasOwn(body, 'goal_id')) {
    const check = validateUuidField(body.goal_id, 'goal_id', { nullable: true });
    if (!check.ok) details.push(...check.details);
    else patch.goal_id = check.value;
  }

  if (hasOwn(body, 'title')) {
    const check = validateTitleOrName(body.title, 'title');
    if (!check.ok) details.push(...check.details);
    else patch.title = check.value;
  }

  if (hasOwn(body, 'deadline')) {
    const check = validateDateString(body.deadline, 'deadline', { nullable: true });
    if (!check.ok) details.push(...check.details);
    else patch.deadline = check.value;
  }

  if (hasOwn(body, 'priority')) {
    const check = validatePriority(body.priority);
    if (!check.ok) details.push(...check.details);
    else patch.priority = check.value;
  }

  if (hasOwn(body, 'notes')) {
    const check = validateNotes(body.notes);
    if (!check.ok) details.push(...check.details);
    else patch.notes = check.value;
  }

  if (hasOwn(body, 'status')) {
    const check = validateStatus(body.status, true);
    if (!check.ok) details.push(...check.details);
    else patch.status = check.value;
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  if (Object.keys(patch).length === 0) {
    return {
      ok: false,
      details: [{ field: 'body', message: 'At least one updatable field is required' }],
    };
  }

  return { ok: true, value: patch };
}

async function verifyProjectReferences(
  supabase: SupabaseClient,
  userId: string,
  refs: { periodId?: string; goalId?: string | null }
): Promise<
  | { ok: true }
  | { ok: false; kind: 'bad_request'; details: ValidationDetail[] }
  | { ok: false; kind: 'internal' }
> {
  const details: ValidationDetail[] = [];

  if (refs.periodId !== undefined) {
    const check = await verifyOwnedReference(supabase, 'periods', refs.periodId, userId);
    if (!check.ok) {
      return { ok: false, kind: 'internal' };
    }
    if (!check.exists) {
      details.push({ field: 'period_id', message: 'Referenced period_id does not exist' });
    }
  }

  if (refs.goalId !== undefined && refs.goalId !== null) {
    const check = await verifyOwnedReference(supabase, 'goals', refs.goalId, userId);
    if (!check.ok) {
      return { ok: false, kind: 'internal' };
    }
    if (!check.exists) {
      details.push({ field: 'goal_id', message: 'Referenced goal_id does not exist' });
    }
  }

  if (details.length > 0) {
    return { ok: false, kind: 'bad_request', details };
  }

  return { ok: true };
}

/**
 * Lists projects owned by `userId` with optional filters, sorted by deadline, priority, title, and id.
 */
export async function listProjects(
  supabase: SupabaseClient,
  userId: string,
  filter: ListProjectsFilter = {}
): Promise<ListProjectsResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }

  let query = supabase.from('projects').select(PROJECT_SELECT_COLUMNS).eq('user_id', userId);

  if (filter.periodId !== undefined) {
    query = query.eq('period_id', filter.periodId);
  }
  if (filter.goalId !== undefined) {
    query = query.eq('goal_id', filter.goalId);
  }
  if (filter.statuses !== undefined && filter.statuses.length > 0) {
    query = query.in('status', filter.statuses);
  }

  const { data, error } = await query;

  if (error || !Array.isArray(data)) {
    return { ok: false, kind: 'internal', cause: error };
  }

  const projects = (data as unknown as Record<string, unknown>[])
    .map(toProjectRecord)
    .sort(compareByDeadlinePriorityTitleId);

  return { ok: true, projects };
}

/**
 * Verifies referenced ownership and creates a project owned by `userId`.
 */
export async function createProject(
  supabase: SupabaseClient,
  userId: string,
  input: CreateProjectInput
): Promise<CreateProjectResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }

  const refCheck = await verifyProjectReferences(supabase, userId, {
    periodId: input.period_id,
    goalId: input.goal_id,
  });
  if (!refCheck.ok) {
    return refCheck;
  }

  const { data, error } = await supabase
    .from('projects')
    .insert({
      user_id: userId,
      period_id: input.period_id,
      goal_id: input.goal_id,
      title: input.title,
      deadline: input.deadline,
      priority: input.priority,
      notes: input.notes,
      status: input.status,
    })
    .select(PROJECT_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    return { ok: false, kind: 'internal', cause: error };
  }

  return { ok: true, project: toProjectRecord(data as unknown as Record<string, unknown>) };
}

/**
 * Fetches a single project owned by `userId`, returning `not_found` for non-UUIDs or missing rows.
 */
export async function getProjectById(
  supabase: SupabaseClient,
  userId: string,
  id: string
): Promise<GetProjectResult> {
  if (!isValidUuid(id)) {
    return { ok: false, kind: 'not_found' };
  }
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }

  const { data, error } = await supabase
    .from('projects')
    .select(PROJECT_SELECT_COLUMNS)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    return { ok: false, kind: 'internal', cause: error };
  }
  if (!data) {
    return { ok: false, kind: 'not_found' };
  }

  return { ok: true, project: toProjectRecord(data as unknown as Record<string, unknown>) };
}

/**
 * Verifies any updated reference ownership and updates a project owned by `userId`.
 */
export async function updateProject(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  patch: UpdateProjectInput
): Promise<UpdateProjectResult> {
  if (!isValidUuid(id)) {
    return { ok: false, kind: 'not_found' };
  }
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }

  const refCheck = await verifyProjectReferences(supabase, userId, {
    periodId: patch.period_id,
    goalId: patch.goal_id,
  });
  if (!refCheck.ok) {
    return refCheck;
  }

  const { data, error } = await supabase
    .from('projects')
    .update(patch)
    .eq('id', id)
    .eq('user_id', userId)
    .select(PROJECT_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    return { ok: false, kind: 'internal', cause: error };
  }
  if (!data) {
    return { ok: false, kind: 'not_found' };
  }

  return { ok: true, project: toProjectRecord(data as unknown as Record<string, unknown>) };
}

/**
 * Archives, detaches child tasks/study_sessions, and deletes a project via `delete_planning_record`.
 */
export async function deleteProject(
  supabase: SupabaseClient,
  userId: string,
  tokenId: string | null,
  id: string
): Promise<DeleteProjectResult> {
  if (!isValidUuid(id)) {
    return { ok: false, kind: 'not_found' };
  }
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }

  const { data, error } = await supabase.rpc('delete_planning_record', {
    p_table_name: 'projects',
    p_record_id: id,
    p_user_id: userId,
    p_token_id: tokenId ?? null,
  });

  if (error || !data || typeof data !== 'object') {
    return { ok: false, kind: 'internal', cause: error };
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

  return { ok: false, kind: 'internal' };
}
