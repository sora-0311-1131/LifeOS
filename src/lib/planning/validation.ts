import type { EntityStatus, ExtendedStatus, Priority } from '@/types';
import type { ValidationDetail } from './responses';

/**
 * Pure input validation helpers for `/api/planning/*` routes.
 * Spec: docs/planning-api/spec.md §5, §6, §8.
 */

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; details: ValidationDetail[] };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_TITLE_OR_NAME_LENGTH = 200;
const MAX_NOTES_LENGTH = 10000;

const VALID_PRIORITIES: ReadonlySet<string> = new Set<Priority>(['P0', 'P1', 'P2']);
const VALID_ENTITY_STATUSES: ReadonlySet<string> = new Set<EntityStatus>([
  'todo',
  'in-progress',
  'done',
]);
const VALID_EXTENDED_STATUSES: ReadonlySet<string> = new Set<ExtendedStatus>([
  'todo',
  'in-progress',
  'pending',
  'done',
]);

function toReadonlySet(fields: ReadonlySet<string> | readonly string[]): ReadonlySet<string> {
  return fields instanceof Set ? fields : new Set(fields);
}

/**
 * Reads and parses the request body as a non-null, non-array JSON object.
 */
export async function readJsonObject(
  request: Request
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; details: ValidationDetail[] }> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return {
      ok: false,
      details: [{ field: 'body', message: 'Request body must be valid JSON' }],
    };
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      details: [{ field: 'body', message: 'Request body must be a JSON object' }],
    };
  }

  return { ok: true, data: parsed as Record<string, unknown> };
}

/**
 * Strict UUID format check (8-4-4-4-12 hex digits) without trimming.
 */
export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/**
 * Returns validation details for any own key in `body` outside `allowedFields`.
 * System-managed fields (`id`, `user_id`, `created_at`, `updated_at`) should never be in `allowedFields`.
 */
export function rejectUnknownFields(
  body: Record<string, unknown>,
  allowedFields: ReadonlySet<string> | readonly string[]
): ValidationDetail[] {
  const allowed = toReadonlySet(allowedFields);
  const details: ValidationDetail[] = [];

  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) {
      details.push({ field: key, message: 'Unknown field' });
    }
  }

  return details;
}

/**
 * Validates `title` or `name`: must be a string whose trimmed length is between 1 and 200.
 */
export function validateTitleOrName(value: unknown, field: string): ValidationResult<string> {
  if (typeof value !== 'string') {
    return {
      ok: false,
      details: [{ field, message: `${field} must be a string` }],
    };
  }

  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > MAX_TITLE_OR_NAME_LENGTH) {
    return {
      ok: false,
      details: [
        {
          field,
          message: `${field} must be between 1 and ${MAX_TITLE_OR_NAME_LENGTH} characters after trimming`,
        },
      ],
    };
  }

  return { ok: true, value: trimmed };
}

/**
 * Validates `notes`: must be `null` or a string of at most 10,000 characters.
 */
export function validateNotes(value: unknown): ValidationResult<string | null> {
  if (value === null) {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return {
      ok: false,
      details: [{ field: 'notes', message: 'notes must be a string or null' }],
    };
  }
  if (value.length > MAX_NOTES_LENGTH) {
    return {
      ok: false,
      details: [{ field: 'notes', message: `notes must be ${MAX_NOTES_LENGTH} characters or fewer` }],
    };
  }
  return { ok: true, value };
}

function isValidCalendarDate(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Validates a `YYYY-MM-DD` string representing a real calendar date.
 */
export function validateDateString(
  value: unknown,
  field: string,
  options?: { nullable?: false }
): ValidationResult<string>;
export function validateDateString(
  value: unknown,
  field: string,
  options: { nullable: true }
): ValidationResult<string | null>;
export function validateDateString(
  value: unknown,
  field: string,
  options?: { nullable?: boolean }
): ValidationResult<string | null>;
export function validateDateString(
  value: unknown,
  field: string,
  options?: { nullable?: boolean }
): ValidationResult<string | null> {
  if (options?.nullable && value === null) {
    return { ok: true, value: null };
  }

  if (typeof value !== 'string' || !isValidCalendarDate(value)) {
    return {
      ok: false,
      details: [
        {
          field,
          message: options?.nullable
            ? `${field} must be a valid YYYY-MM-DD date or null`
            : `${field} must be a valid YYYY-MM-DD date`,
        },
      ],
    };
  }

  return { ok: true, value };
}

/**
 * Ensures `startDate <= endDate` for validated `YYYY-MM-DD` date strings.
 */
export function validateDateRange(
  startDate: string,
  endDate: string,
  field = 'end_date'
): { ok: true } | { ok: false; details: ValidationDetail[] } {
  if (startDate > endDate) {
    return {
      ok: false,
      details: [{ field, message: 'Start date must be on or before end date' }],
    };
  }
  return { ok: true };
}

/**
 * Validates `priority`: `'P0' | 'P1' | 'P2' | null`.
 */
export function validatePriority(value: unknown): ValidationResult<Priority | null> {
  if (value === null) {
    return { ok: true, value: null };
  }
  if (typeof value === 'string' && VALID_PRIORITIES.has(value)) {
    return { ok: true, value: value as Priority };
  }
  return {
    ok: false,
    details: [{ field: 'priority', message: 'priority must be P0, P1, P2, or null' }],
  };
}

/**
 * Validates `status`: `'todo' | 'in-progress' | 'done'` (plus `'pending'` when `allowPending` is true).
 */
export function validateStatus(
  value: unknown,
  allowPending: false
): ValidationResult<EntityStatus>;
export function validateStatus(
  value: unknown,
  allowPending: true
): ValidationResult<ExtendedStatus>;
export function validateStatus(
  value: unknown,
  allowPending: boolean
): ValidationResult<ExtendedStatus>;
export function validateStatus(
  value: unknown,
  allowPending: boolean
): ValidationResult<ExtendedStatus> {
  const allowed = allowPending ? VALID_EXTENDED_STATUSES : VALID_ENTITY_STATUSES;
  if (typeof value === 'string' && allowed.has(value)) {
    return { ok: true, value: value as ExtendedStatus };
  }
  return {
    ok: false,
    details: [
      {
        field: 'status',
        message: allowPending
          ? 'status must be todo, in-progress, pending, or done'
          : 'status must be todo, in-progress, or done',
      },
    ],
  };
}

/**
 * Validates a UUID field (e.g., `period_id`, `goal_id`, `project_id`), optionally allowing `null`.
 */
export function validateUuidField(
  value: unknown,
  field: string,
  options?: { nullable?: false }
): ValidationResult<string>;
export function validateUuidField(
  value: unknown,
  field: string,
  options: { nullable: true }
): ValidationResult<string | null>;
export function validateUuidField(
  value: unknown,
  field: string,
  options?: { nullable?: boolean }
): ValidationResult<string | null>;
export function validateUuidField(
  value: unknown,
  field: string,
  options?: { nullable?: boolean }
): ValidationResult<string | null> {
  if (options?.nullable && value === null) {
    return { ok: true, value: null };
  }
  if (isValidUuid(value)) {
    return { ok: true, value };
  }
  return {
    ok: false,
    details: [
      {
        field,
        message: options?.nullable
          ? `${field} must be a valid UUID or null`
          : `${field} must be a valid UUID`,
      },
    ],
  };
}

/**
 * Rejects empty PATCH `{}` payloads with 400 Bad Request details.
 */
export function requireNonEmptyPatch(
  body: Record<string, unknown>
): { ok: true } | { ok: false; details: ValidationDetail[] } {
  if (Object.keys(body).length === 0) {
    return {
      ok: false,
      details: [{ field: 'body', message: 'At least one updatable field is required' }],
    };
  }
  return { ok: true };
}

/**
 * Extracts allowed query parameters and rejects unknown or duplicated parameter names.
 */
export function parseQueryParams(
  searchParams: URLSearchParams,
  allowedKeys: ReadonlySet<string> | readonly string[]
): { ok: true; params: Record<string, string> } | { ok: false; details: ValidationDetail[] } {
  const allowed = toReadonlySet(allowedKeys);
  const details: ValidationDetail[] = [];
  const reportedKeys = new Set<string>();
  const params: Record<string, string> = {};

  for (const key of searchParams.keys()) {
    if (reportedKeys.has(key)) continue;

    if (!allowed.has(key)) {
      reportedKeys.add(key);
      details.push({ field: key, message: 'Unknown query parameter' });
      continue;
    }

    const values = searchParams.getAll(key);
    if (values.length > 1) {
      reportedKeys.add(key);
      details.push({ field: key, message: 'Duplicate query parameter' });
      continue;
    }

    params[key] = values[0];
  }

  if (details.length > 0) {
    return { ok: false, details };
  }

  return { ok: true, params };
}

/**
 * Parses a comma-separated `status` query filter (e.g. `todo,in-progress`).
 * Rejects empty strings, trailing/leading/consecutive commas, and invalid status values.
 */
export function parseStatusFilter(
  raw: string,
  allowPending: false
): ValidationResult<EntityStatus[]>;
export function parseStatusFilter(
  raw: string,
  allowPending: true
): ValidationResult<ExtendedStatus[]>;
export function parseStatusFilter(
  raw: string,
  allowPending: boolean
): ValidationResult<ExtendedStatus[]>;
export function parseStatusFilter(
  raw: string,
  allowPending: boolean
): ValidationResult<ExtendedStatus[]> {
  if (raw.length === 0) {
    return {
      ok: false,
      details: [{ field: 'status', message: 'status filter must not be empty' }],
    };
  }

  const parts = raw.split(',');
  const unique = new Set<ExtendedStatus>();

  for (const part of parts) {
    const check = validateStatus(part, allowPending);
    if (!check.ok) {
      return {
        ok: false,
        details: [
          {
            field: 'status',
            message: allowPending
              ? 'status filter must contain only todo, in-progress, pending, or done'
              : 'status filter must contain only todo, in-progress, or done',
          },
        ],
      };
    }
    unique.add(check.value);
  }

  return { ok: true, value: Array.from(unique) };
}
