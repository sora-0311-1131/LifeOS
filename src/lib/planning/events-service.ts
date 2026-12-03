import type { SupabaseClient } from '@supabase/supabase-js';
import { logPlanningError, type ValidationDetail } from './responses';
import { compareEventsByDateAsc } from './sort';
import {
  isValidUuid,
  parseQueryParams,
  rejectUnknownFields,
  requireNonEmptyPatch,
  validateDateRange,
  validateDateString,
  validateNotes,
  validateTitleOrName,
  type ValidationResult,
} from './validation';

/**
 * Service layer and resource-specific validators for `/api/planning/events`.
 * Spec: docs/planning-api/spec.md §5, §6, §7, §8, §9.
 */

export const EVENT_SELECT_COLUMNS = 'id, title, date, notes, created_at, updated_at' as const;
export const EVENT_ALLOWED_FIELDS = ['title', 'date', 'notes'] as const;
export const EVENT_ALLOWED_QUERY_PARAMS = ['from', 'to'] as const;

export interface EventRecord {
  id: string;
  title: string;
  date: string;
  notes: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface ListEventsFilters {
  from?: string;
  to?: string;
}

export interface CreateEventInput {
  title: string;
  date: string;
  notes: string | null;
}

export interface UpdateEventInput {
  title?: string;
  date?: string;
  notes?: string | null;
}

export type ListEventsResult =
  | { ok: true; events: EventRecord[] }
  | { ok: false; internalError: true };

export type GetEventResult =
  | { ok: true; status: 'found'; event: EventRecord }
  | { ok: true; status: 'not_found' }
  | { ok: false; internalError: true };

export type CreateEventResult =
  | { ok: true; event: EventRecord }
  | { ok: false; internalError: true };

export type UpdateEventResult =
  | { ok: true; status: 'updated'; event: EventRecord }
  | { ok: true; status: 'not_found' }
  | { ok: false; status: 400; details: ValidationDetail[] }
  | { ok: false; internalError: true };

export type DeleteEventResult =
  | { ok: true; status: 'deleted'; deleted: { id: string; archive_id: string } }
  | { ok: true; status: 'not_found' }
  | { ok: false; internalError: true };

function toEventRecord(raw: unknown): EventRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (
    typeof row.id !== 'string' ||
    typeof row.title !== 'string' ||
    typeof row.date !== 'string'
  ) {
    return null;
  }
  return {
    id: row.id,
    title: row.title,
    date: row.date,
    notes: typeof row.notes === 'string' ? row.notes : null,
    created_at: typeof row.created_at === 'string' ? row.created_at : null,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
  };
}

export function validateListEventsQuery(
  searchParams: URLSearchParams
): ValidationResult<ListEventsFilters> {
  const parsed = parseQueryParams(searchParams, EVENT_ALLOWED_QUERY_PARAMS);
  if (!parsed.ok) {
    return parsed;
  }

  const details: ValidationDetail[] = [];
  const filters: ListEventsFilters = {};

  if (parsed.params.from !== undefined) {
    const fromCheck = validateDateString(parsed.params.from, 'from');
    if (!fromCheck.ok) {
      details.push(...fromCheck.details);
    } else {
      filters.from = fromCheck.value;
    }
  }

  if (parsed.params.to !== undefined) {
    const toCheck = validateDateString(parsed.params.to, 'to');
    if (!toCheck.ok) {
      details.push(...toCheck.details);
    } else {
      filters.to = toCheck.value;
    }
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  if (filters.from !== undefined && filters.to !== undefined) {
    const rangeCheck = validateDateRange(filters.from, filters.to, 'to');
    if (!rangeCheck.ok) {
      return rangeCheck;
    }
  }

  return { ok: true, value: filters };
}

export function validateCreateEventPayload(
  body: Record<string, unknown>
): ValidationResult<CreateEventInput> {
  const details: ValidationDetail[] = [...rejectUnknownFields(body, EVENT_ALLOWED_FIELDS)];

  const titleCheck = validateTitleOrName(body.title, 'title');
  if (!titleCheck.ok) details.push(...titleCheck.details);

  const dateCheck = validateDateString(body.date, 'date');
  if (!dateCheck.ok) details.push(...dateCheck.details);

  let notesValue: string | null = null;
  if (Object.prototype.hasOwnProperty.call(body, 'notes')) {
    const notesCheck = validateNotes(body.notes);
    if (!notesCheck.ok) {
      details.push(...notesCheck.details);
    } else {
      notesValue = notesCheck.value;
    }
  }

  if (details.length > 0 || !titleCheck.ok || !dateCheck.ok) {
    return { ok: false, details };
  }

  return {
    ok: true,
    value: {
      title: titleCheck.value,
      date: dateCheck.value,
      notes: notesValue,
    },
  };
}

export function validateUpdateEventPayload(
  body: Record<string, unknown>
): ValidationResult<UpdateEventInput> {
  const nonEmpty = requireNonEmptyPatch(body);
  if (!nonEmpty.ok) {
    return nonEmpty;
  }

  const details: ValidationDetail[] = [...rejectUnknownFields(body, EVENT_ALLOWED_FIELDS)];
  const patch: UpdateEventInput = {};

  if (Object.prototype.hasOwnProperty.call(body, 'title')) {
    const titleCheck = validateTitleOrName(body.title, 'title');
    if (!titleCheck.ok) {
      details.push(...titleCheck.details);
    } else {
      patch.title = titleCheck.value;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'date')) {
    const dateCheck = validateDateString(body.date, 'date');
    if (!dateCheck.ok) {
      details.push(...dateCheck.details);
    } else {
      patch.date = dateCheck.value;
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

export async function listEvents(
  supabase: SupabaseClient,
  userId: string,
  filters: ListEventsFilters = {}
): Promise<ListEventsResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  let query = supabase
    .from('events')
    .select(EVENT_SELECT_COLUMNS)
    .eq('user_id', userId);

  if (filters.from !== undefined) {
    query = query.gte('date', filters.from);
  }
  if (filters.to !== undefined) {
    query = query.lte('date', filters.to);
  }

  const { data, error } = await query;
  if (error || !Array.isArray(data)) {
    logPlanningError('Failed to list events');
    return { ok: false, internalError: true };
  }

  const events = data
    .map(toEventRecord)
    .filter((row): row is EventRecord => row !== null)
    .sort(compareEventsByDateAsc);

  return { ok: true, events };
}

export async function getEventById(
  supabase: SupabaseClient,
  userId: string,
  id: string
): Promise<GetEventResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  if (!isValidUuid(id)) {
    return { ok: true, status: 'not_found' };
  }

  const { data, error } = await supabase
    .from('events')
    .select(EVENT_SELECT_COLUMNS)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to fetch event');
    return { ok: false, internalError: true };
  }

  if (!data) {
    return { ok: true, status: 'not_found' };
  }

  const event = toEventRecord(data);
  if (!event) {
    logPlanningError('Invalid event row returned from database');
    return { ok: false, internalError: true };
  }

  return { ok: true, status: 'found', event };
}

export async function createEvent(
  supabase: SupabaseClient,
  userId: string,
  input: CreateEventInput
): Promise<CreateEventResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  const { data, error } = await supabase
    .from('events')
    .insert({
      user_id: userId,
      title: input.title,
      date: input.date,
      notes: input.notes,
    })
    .select(EVENT_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    logPlanningError('Failed to create event');
    return { ok: false, internalError: true };
  }

  const event = toEventRecord(data);
  if (!event) {
    logPlanningError('Invalid event row returned after create');
    return { ok: false, internalError: true };
  }

  return { ok: true, event };
}

export async function updateEvent(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  patch: UpdateEventInput
): Promise<UpdateEventResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  if (!isValidUuid(id)) {
    return { ok: true, status: 'not_found' };
  }

  const hasFields =
    patch.title !== undefined || patch.date !== undefined || patch.notes !== undefined;
  if (!hasFields) {
    return {
      ok: false,
      status: 400,
      details: [{ field: 'body', message: 'At least one updatable field is required' }],
    };
  }

  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (patch.title !== undefined) updatePayload.title = patch.title;
  if (patch.date !== undefined) updatePayload.date = patch.date;
  if (patch.notes !== undefined) updatePayload.notes = patch.notes;

  const { data, error } = await supabase
    .from('events')
    .update(updatePayload)
    .eq('id', id)
    .eq('user_id', userId)
    .select(EVENT_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    logPlanningError('Failed to update event');
    return { ok: false, internalError: true };
  }

  if (!data) {
    return { ok: true, status: 'not_found' };
  }

  const event = toEventRecord(data);
  if (!event) {
    logPlanningError('Invalid event row returned after update');
    return { ok: false, internalError: true };
  }

  return { ok: true, status: 'updated', event };
}

export async function deleteEvent(
  supabase: SupabaseClient,
  userId: string,
  id: string,
  tokenId: string | null
): Promise<DeleteEventResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  if (!isValidUuid(id)) {
    return { ok: true, status: 'not_found' };
  }

  const { data, error } = await supabase.rpc('delete_planning_record', {
    p_table_name: 'events',
    p_record_id: id,
    p_user_id: userId,
    p_token_id: tokenId,
  });

  if (error) {
    logPlanningError('Failed to delete event');
    return { ok: false, internalError: true };
  }

  if (!data || typeof data !== 'object') {
    logPlanningError('Unexpected delete_planning_record response for events');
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

  logPlanningError('Unexpected delete_planning_record payload for events');
  return { ok: false, internalError: true };
}
