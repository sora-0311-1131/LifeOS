import type { SupabaseClient } from '@supabase/supabase-js';
import { logPlanningError, type ValidationDetail } from './responses';
import { comparePeriodsByStartDateDesc } from './sort';
import {
  isValidUuid,
  rejectUnknownFields,
  requireNonEmptyPatch,
  validateDateRange,
  validateDateString,
  validateNotes,
  validateTitleOrName,
  type ValidationResult,
} from './validation';

/**
 * Service layer and input parsers for `/api/planning/periods`.
 * Spec: docs/planning-api/spec.md §5–§9.
 */

export const PERIOD_SELECT_COLUMNS = 'id, name, start_date, end_date, notes';

export const PERIOD_ALLOWED_FIELDS = ['name', 'start_date', 'end_date', 'notes'] as const;

export interface PlanningPeriod {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  notes: string | null;
}

export interface CreatePeriodInput {
  name: string;
  start_date: string;
  end_date: string;
  notes: string | null;
}

export interface UpdatePeriodInput {
  name?: string;
  start_date?: string;
  end_date?: string;
  notes?: string | null;
}

export interface DeletePeriodChildren {
  goals: number;
  non_goals: number;
  projects: number;
  tasks: number;
}

export interface DeletedRecordPayload {
  id: string;
  archive_id: string;
}

export type ListPeriodsResult =
  | { ok: true; periods: PlanningPeriod[] }
  | { ok: false; kind: 'internal' };

export type GetPeriodResult =
  | { ok: true; period: PlanningPeriod }
  | { ok: false; kind: 'not_found' | 'internal' };

export type CreatePeriodResult =
  | { ok: true; period: PlanningPeriod }
  | { ok: false; kind: 'internal' };

export type UpdatePeriodResult =
  | { ok: true; period: PlanningPeriod }
  | { ok: false; kind: 'not_found' | 'internal' }
  | { ok: false; kind: 'validation'; details: ValidationDetail[] };

export type DeletePeriodResult =
  | { ok: true; deleted: DeletedRecordPayload }
  | { ok: false; kind: 'not_found' | 'internal' }
  | { ok: false; kind: 'conflict'; children?: DeletePeriodChildren };

function toPlanningPeriod(raw: unknown): PlanningPeriod | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (
    typeof row.id !== 'string' ||
    typeof row.name !== 'string' ||
    typeof row.start_date !== 'string' ||
    typeof row.end_date !== 'string'
  ) {
    return null;
  }

  return {
    id: row.id,
    name: row.name,
    start_date: row.start_date,
    end_date: row.end_date,
    notes: typeof row.notes === 'string' ? row.notes : null,
  };
}

function parseConflictChildren(raw: unknown): DeletePeriodChildren {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    goals: typeof obj.goals === 'number' ? obj.goals : 0,
    non_goals: typeof obj.non_goals === 'number' ? obj.non_goals : 0,
    projects: typeof obj.projects === 'number' ? obj.projects : 0,
    tasks: typeof obj.tasks === 'number' ? obj.tasks : 0,
  };
}

/**
 * Pure input validation for `POST /api/planning/periods`.
 */
export function parseCreatePeriodInput(
  body: Record<string, unknown>
): ValidationResult<CreatePeriodInput> {
  const details: ValidationDetail[] = [...rejectUnknownFields(body, PERIOD_ALLOWED_FIELDS)];

  const nameCheck = validateTitleOrName(body.name, 'name');
  if (!nameCheck.ok) {
    details.push(...nameCheck.details);
  }

  const startDateCheck = validateDateString(body.start_date, 'start_date');
  if (!startDateCheck.ok) {
    details.push(...startDateCheck.details);
  }

  const endDateCheck = validateDateString(body.end_date, 'end_date');
  if (!endDateCheck.ok) {
    details.push(...endDateCheck.details);
  }

  let notes: string | null = null;
  if (Object.hasOwn(body, 'notes')) {
    const notesCheck = validateNotes(body.notes);
    if (!notesCheck.ok) {
      details.push(...notesCheck.details);
    } else {
      notes = notesCheck.value;
    }
  }

  if (startDateCheck.ok && endDateCheck.ok) {
    const rangeCheck = validateDateRange(startDateCheck.value, endDateCheck.value);
    if (!rangeCheck.ok) {
      details.push(...rangeCheck.details);
    }
  }

  if (details.length > 0 || !nameCheck.ok || !startDateCheck.ok || !endDateCheck.ok) {
    return { ok: false, details };
  }

  return {
    ok: true,
    value: {
      name: nameCheck.value,
      start_date: startDateCheck.value,
      end_date: endDateCheck.value,
      notes,
    },
  };
}

/**
 * Pure input validation for `PATCH /api/planning/periods/[id]`.
 */
export function parseUpdatePeriodInput(
  body: Record<string, unknown>
): ValidationResult<UpdatePeriodInput> {
  const nonEmpty = requireNonEmptyPatch(body);
  if (!nonEmpty.ok) {
    return nonEmpty;
  }

  const details: ValidationDetail[] = [...rejectUnknownFields(body, PERIOD_ALLOWED_FIELDS)];
  const value: UpdatePeriodInput = {};

  if (Object.hasOwn(body, 'name')) {
    const nameCheck = validateTitleOrName(body.name, 'name');
    if (!nameCheck.ok) {
      details.push(...nameCheck.details);
    } else {
      value.name = nameCheck.value;
    }
  }

  if (Object.hasOwn(body, 'start_date')) {
    const startDateCheck = validateDateString(body.start_date, 'start_date');
    if (!startDateCheck.ok) {
      details.push(...startDateCheck.details);
    } else {
      value.start_date = startDateCheck.value;
    }
  }

  if (Object.hasOwn(body, 'end_date')) {
    const endDateCheck = validateDateString(body.end_date, 'end_date');
    if (!endDateCheck.ok) {
      details.push(...endDateCheck.details);
    } else {
      value.end_date = endDateCheck.value;
    }
  }

  if (Object.hasOwn(body, 'notes')) {
    const notesCheck = validateNotes(body.notes);
    if (!notesCheck.ok) {
      details.push(...notesCheck.details);
    } else {
      value.notes = notesCheck.value;
    }
  }

  if (value.start_date !== undefined && value.end_date !== undefined) {
    const rangeCheck = validateDateRange(value.start_date, value.end_date);
    if (!rangeCheck.ok) {
      details.push(...rangeCheck.details);
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return { ok: true, value };
}

export async function listPeriods(
  supabase: SupabaseClient,
  userId: string
): Promise<ListPeriodsResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }

  const { data, error } = await supabase
    .from('periods')
    .select(PERIOD_SELECT_COLUMNS)
    .eq('user_id', userId);

  if (error || !Array.isArray(data)) {
    logPlanningError('Failed to list periods', error);
    return { ok: false, kind: 'internal' };
  }

  const periods = data
    .map(toPlanningPeriod)
    .filter((period): period is PlanningPeriod => period !== null)
    .sort(comparePeriodsByStartDateDesc);

  return { ok: true, periods };
}

export async function getPeriodById(
  supabase: SupabaseClient,
  userId: string,
  id: string
): Promise<GetPeriodResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }
  if (!isValidUuid(id)) {
    return { ok: false, kind: 'not_found' };
  }

  const { data, error } = await supabase
    .from('periods')
    .select(PERIOD_SELECT_COLUMNS)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to fetch period', error);
    return { ok: false, kind: 'internal' };
  }
  if (!data) {
    return { ok: false, kind: 'not_found' };
  }

  const period = toPlanningPeriod(data);
  if (!period) {
    logPlanningError('Invalid period row shape');
    return { ok: false, kind: 'internal' };
  }

  return { ok: true, period };
}

export async function createPeriod(
  supabase: SupabaseClient,
  userId: string,
  input: CreatePeriodInput
): Promise<CreatePeriodResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }

  const { data, error } = await supabase
    .from('periods')
    .insert({
      user_id: userId,
      name: input.name,
      start_date: input.start_date,
      end_date: input.end_date,
      notes: input.notes,
    })
    .select(PERIOD_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    logPlanningError('Failed to create period', error);
    return { ok: false, kind: 'internal' };
  }

  const period = toPlanningPeriod(data);
  if (!period) {
    logPlanningError('Invalid created period row shape');
    return { ok: false, kind: 'internal' };
  }

  return { ok: true, period };
}

export async function updatePeriod(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  input: UpdatePeriodInput
): Promise<UpdatePeriodResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }
  if (!isValidUuid(id)) {
    return { ok: false, kind: 'not_found' };
  }

  const updates: Record<string, unknown> = {};
  if (input.name !== undefined) updates.name = input.name;
  if (input.start_date !== undefined) updates.start_date = input.start_date;
  if (input.end_date !== undefined) updates.end_date = input.end_date;
  if (input.notes !== undefined) updates.notes = input.notes;

  if (Object.keys(updates).length === 0) {
    return {
      ok: false,
      kind: 'validation',
      details: [{ field: 'body', message: 'At least one updatable field is required' }],
    };
  }

  if (input.start_date !== undefined || input.end_date !== undefined) {
    const existingResult = await getPeriodById(supabase, userId, id);
    if (!existingResult.ok) {
      return existingResult;
    }

    const nextStartDate = input.start_date ?? existingResult.period.start_date;
    const nextEndDate = input.end_date ?? existingResult.period.end_date;
    const rangeCheck = validateDateRange(nextStartDate, nextEndDate);
    if (!rangeCheck.ok) {
      return { ok: false, kind: 'validation', details: rangeCheck.details };
    }
  }

  const { data, error } = await supabase
    .from('periods')
    .update(updates)
    .eq('id', id)
    .eq('user_id', userId)
    .select(PERIOD_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to update period', error);
    return { ok: false, kind: 'internal' };
  }
  if (!data) {
    return { ok: false, kind: 'not_found' };
  }

  const period = toPlanningPeriod(data);
  if (!period) {
    logPlanningError('Invalid updated period row shape');
    return { ok: false, kind: 'internal' };
  }

  return { ok: true, period };
}

export async function deletePeriod(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  tokenId: string | null
): Promise<DeletePeriodResult> {
  if (!userId) {
    return { ok: false, kind: 'internal' };
  }
  if (!isValidUuid(id)) {
    return { ok: false, kind: 'not_found' };
  }

  const { data, error } = await supabase.rpc('delete_planning_record', {
    p_table_name: 'periods',
    p_record_id: id,
    p_user_id: userId,
    p_token_id: tokenId,
  });

  if (error) {
    logPlanningError('Failed to delete period', error);
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23503') {
      return { ok: false, kind: 'conflict' };
    }
    return { ok: false, kind: 'internal' };
  }

  if (!data || typeof data !== 'object') {
    logPlanningError('Invalid delete_planning_record response');
    return { ok: false, kind: 'internal' };
  }

  const record = data as Record<string, unknown>;
  if (record.status === 'not_found') {
    return { ok: false, kind: 'not_found' };
  }

  if (record.status === 'conflict') {
    return {
      ok: false,
      kind: 'conflict',
      children: parseConflictChildren(record.children),
    };
  }

  if (
    record.status === 'deleted' &&
    typeof record.id === 'string' &&
    typeof record.archive_id === 'string'
  ) {
    return {
      ok: true,
      deleted: {
        id: record.id,
        archive_id: record.archive_id,
      },
    };
  }

  logPlanningError('Unexpected delete_planning_record status');
  return { ok: false, kind: 'internal' };
}
