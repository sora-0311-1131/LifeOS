import type { SupabaseClient } from '@supabase/supabase-js';
import { verifyOwnedReference } from './ownership';
import { logPlanningError, type ValidationDetail } from './responses';
import {
  isValidUuid,
  parseQueryParams,
  rejectUnknownFields,
  requireNonEmptyPatch,
  validateNotes,
  validateTitleOrName,
  validateUuidField,
  type ValidationResult,
} from './validation';

/**
 * Service layer and resource-specific validators for `/api/planning/non-goals`.
 * Spec: docs/planning-api/spec.md §5, §6, §7, §8, §9.
 */

export const NON_GOAL_SELECT_COLUMNS = 'id, period_id, title, notes' as const;
export const NON_GOAL_ALLOWED_FIELDS = ['period_id', 'title', 'notes'] as const;
export const NON_GOAL_ALLOWED_QUERY_PARAMS = ['period_id'] as const;

export interface NonGoalRecord {
  id: string;
  period_id: string;
  title: string;
  notes: string | null;
}

export interface ListNonGoalsFilters {
  period_id?: string;
}

export interface CreateNonGoalInput {
  period_id: string;
  title: string;
  notes: string | null;
}

export interface UpdateNonGoalInput {
  period_id?: string;
  title?: string;
  notes?: string | null;
}

export type ListNonGoalsResult =
  | { ok: true; nonGoals: NonGoalRecord[] }
  | { ok: false; internalError: true };

export type GetNonGoalResult =
  | { ok: true; status: 'found'; nonGoal: NonGoalRecord }
  | { ok: true; status: 'not_found' }
  | { ok: false; internalError: true };

export type CreateNonGoalResult =
  | { ok: true; nonGoal: NonGoalRecord }
  | { ok: false; status: 400; details: ValidationDetail[] }
  | { ok: false; internalError: true };

export type UpdateNonGoalResult =
  | { ok: true; status: 'updated'; nonGoal: NonGoalRecord }
  | { ok: true; status: 'not_found' }
  | { ok: false; status: 400; details: ValidationDetail[] }
  | { ok: false; internalError: true };

export type DeleteNonGoalResult =
  | { ok: true; status: 'deleted'; deleted: { id: string; archive_id: string } }
  | { ok: true; status: 'not_found' }
  | { ok: false; internalError: true };

function toNonGoalRecord(raw: unknown): NonGoalRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (
    typeof row.id !== 'string' ||
    typeof row.period_id !== 'string' ||
    typeof row.title !== 'string'
  ) {
    return null;
  }
  return {
    id: row.id,
    period_id: row.period_id,
    title: row.title,
    notes: typeof row.notes === 'string' ? row.notes : null,
  };
}

/**
 * Deterministic sort order for `non_goals`: `title` (`localeCompare(..., 'ja')`) -> `id` asc.
 * (`non_goals` has no `deadline` or `priority` columns.)
 */
export function compareNonGoals(a: NonGoalRecord, b: NonGoalRecord): number {
  const byTitle = a.title.localeCompare(b.title, 'ja');
  if (byTitle !== 0) return byTitle;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function validateListNonGoalsQuery(
  searchParams: URLSearchParams
): ValidationResult<ListNonGoalsFilters> {
  const parsed = parseQueryParams(searchParams, NON_GOAL_ALLOWED_QUERY_PARAMS);
  if (!parsed.ok) {
    return parsed;
  }

  const filters: ListNonGoalsFilters = {};
  if (parsed.params.period_id !== undefined) {
    const periodCheck = validateUuidField(parsed.params.period_id, 'period_id');
    if (!periodCheck.ok) {
      return periodCheck;
    }
    filters.period_id = periodCheck.value;
  }

  return { ok: true, value: filters };
}

export function validateCreateNonGoalPayload(
  body: Record<string, unknown>
): ValidationResult<CreateNonGoalInput> {
  const details: ValidationDetail[] = [...rejectUnknownFields(body, NON_GOAL_ALLOWED_FIELDS)];

  const periodCheck = validateUuidField(body.period_id, 'period_id');
  if (!periodCheck.ok) details.push(...periodCheck.details);

  const titleCheck = validateTitleOrName(body.title, 'title');
  if (!titleCheck.ok) details.push(...titleCheck.details);

  let notesValue: string | null = null;
  if (Object.prototype.hasOwnProperty.call(body, 'notes')) {
    const notesCheck = validateNotes(body.notes);
    if (!notesCheck.ok) {
      details.push(...notesCheck.details);
    } else {
      notesValue = notesCheck.value;
    }
  }

  if (details.length > 0 || !periodCheck.ok || !titleCheck.ok) {
    return { ok: false, details };
  }

  return {
    ok: true,
    value: {
      period_id: periodCheck.value,
      title: titleCheck.value,
      notes: notesValue,
    },
  };
}

export function validateUpdateNonGoalPayload(
  body: Record<string, unknown>
): ValidationResult<UpdateNonGoalInput> {
  const nonEmpty = requireNonEmptyPatch(body);
  if (!nonEmpty.ok) {
    return nonEmpty;
  }

  const details: ValidationDetail[] = [...rejectUnknownFields(body, NON_GOAL_ALLOWED_FIELDS)];
  const patch: UpdateNonGoalInput = {};

  if (Object.prototype.hasOwnProperty.call(body, 'period_id')) {
    const periodCheck = validateUuidField(body.period_id, 'period_id');
    if (!periodCheck.ok) {
      details.push(...periodCheck.details);
    } else {
      patch.period_id = periodCheck.value;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'title')) {
    const titleCheck = validateTitleOrName(body.title, 'title');
    if (!titleCheck.ok) {
      details.push(...titleCheck.details);
    } else {
      patch.title = titleCheck.value;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'notes')) {
    const notesCheck = validateNotes(body.notes);
    if (!notesCheck.ok) {
      details.push(...notesCheck.details);
    } else {
      patch.notes = notesCheck.value;
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return { ok: true, value: patch };
}

export async function listNonGoals(
  supabase: SupabaseClient,
  userId: string,
  filters: ListNonGoalsFilters = {}
): Promise<ListNonGoalsResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  let query = supabase
    .from('non_goals')
    .select(NON_GOAL_SELECT_COLUMNS)
    .eq('user_id', userId);

  if (filters.period_id !== undefined) {
    query = query.eq('period_id', filters.period_id);
  }

  const { data, error } = await query;
  if (error || !Array.isArray(data)) {
    logPlanningError('Failed to list non_goals');
    return { ok: false, internalError: true };
  }

  const nonGoals = data
    .map(toNonGoalRecord)
    .filter((row): row is NonGoalRecord => row !== null)
    .sort(compareNonGoals);

  return { ok: true, nonGoals };
}

export async function getNonGoalById(
  supabase: SupabaseClient,
  userId: string,
  id: string
): Promise<GetNonGoalResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  if (!isValidUuid(id)) {
    return { ok: true, status: 'not_found' };
  }

  const { data, error } = await supabase
    .from('non_goals')
    .select(NON_GOAL_SELECT_COLUMNS)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to fetch non_goal');
    return { ok: false, internalError: true };
  }

  if (!data) {
    return { ok: true, status: 'not_found' };
  }

  const nonGoal = toNonGoalRecord(data);
  if (!nonGoal) {
    logPlanningError('Invalid non_goal row returned from database');
    return { ok: false, internalError: true };
  }

  return { ok: true, status: 'found', nonGoal };
}

export async function createNonGoal(
  supabase: SupabaseClient,
  userId: string,
  input: CreateNonGoalInput
): Promise<CreateNonGoalResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  const ownership = await verifyOwnedReference(supabase, 'periods', input.period_id, userId);
  if (!ownership.ok) {
    logPlanningError('Failed to verify period_id ownership for non_goal create');
    return { ok: false, internalError: true };
  }
  if (!ownership.exists) {
    return {
      ok: false,
      status: 400,
      details: [{ field: 'period_id', message: 'Referenced period does not exist' }],
    };
  }

  const { data, error } = await supabase
    .from('non_goals')
    .insert({
      user_id: userId,
      period_id: input.period_id,
      title: input.title,
      notes: input.notes,
    })
    .select(NON_GOAL_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    logPlanningError('Failed to create non_goal');
    return { ok: false, internalError: true };
  }

  const nonGoal = toNonGoalRecord(data);
  if (!nonGoal) {
    logPlanningError('Invalid non_goal row returned after create');
    return { ok: false, internalError: true };
  }

  return { ok: true, nonGoal };
}

export async function updateNonGoal(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  patch: UpdateNonGoalInput
): Promise<UpdateNonGoalResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  if (!isValidUuid(id)) {
    return { ok: true, status: 'not_found' };
  }

  const updatePayload: Record<string, unknown> = {};
  if (patch.period_id !== undefined) updatePayload.period_id = patch.period_id;
  if (patch.title !== undefined) updatePayload.title = patch.title;
  if (patch.notes !== undefined) updatePayload.notes = patch.notes;

  if (Object.keys(updatePayload).length === 0) {
    return {
      ok: false,
      status: 400,
      details: [{ field: 'body', message: 'At least one updatable field is required' }],
    };
  }

  if (patch.period_id !== undefined) {
    const ownership = await verifyOwnedReference(supabase, 'periods', patch.period_id, userId);
    if (!ownership.ok) {
      logPlanningError('Failed to verify period_id ownership for non_goal update');
      return { ok: false, internalError: true };
    }
    if (!ownership.exists) {
      return {
        ok: false,
        status: 400,
        details: [{ field: 'period_id', message: 'Referenced period does not exist' }],
      };
    }
  }

  const { data, error } = await supabase
    .from('non_goals')
    .update(updatePayload)
    .eq('id', id)
    .eq('user_id', userId)
    .select(NON_GOAL_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to update non_goal');
    return { ok: false, internalError: true };
  }

  if (!data) {
    return { ok: true, status: 'not_found' };
  }

  const nonGoal = toNonGoalRecord(data);
  if (!nonGoal) {
    logPlanningError('Invalid non_goal row returned after update');
    return { ok: false, internalError: true };
  }

  return { ok: true, status: 'updated', nonGoal };
}

export async function deleteNonGoal(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  tokenId: string | null
): Promise<DeleteNonGoalResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  if (!isValidUuid(id)) {
    return { ok: true, status: 'not_found' };
  }

  const { data, error } = await supabase.rpc('delete_planning_record', {
    p_table_name: 'non_goals',
    p_record_id: id,
    p_user_id: userId,
    p_token_id: tokenId,
  });

  if (error) {
    logPlanningError('Failed to delete non_goal');
    return { ok: false, internalError: true };
  }

  if (!data || typeof data !== 'object') {
    logPlanningError('Unexpected delete_planning_record response for non_goals');
    return { ok: false, internalError: true };
  }

  const result = data as Record<string, unknown>;
  if (result.status === 'not_found') {
    return { ok: true, status: 'not_found' };
  }

  if (
    result.status === 'deleted' &&
    typeof result.id === 'string' &&
    typeof result.archive_id === 'string'
  ) {
    return {
      ok: true,
      status: 'deleted',
      deleted: { id: result.id, archive_id: result.archive_id },
    };
  }

  logPlanningError('Unexpected delete_planning_record payload for non_goals');
  return { ok: false, internalError: true };
}
