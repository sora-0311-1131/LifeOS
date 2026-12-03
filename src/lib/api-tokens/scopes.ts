/**
 * Scopes that can be granted to a Personal API Token (`public.api_tokens.scopes`).
 *
 * This module has no server-only dependencies so the settings UI can share the same list.
 * - `study:write`: Study punch-in / punch-out and edits (iOS Shortcuts / NFC)
 * - `study:read`: Study read access
 * - `planning:{read,write,delete}`: Summary scopes across all 6 planning tables
 * - `<table_name>:{read,write,delete}`: Per-table scopes for `periods`, `goals`, `non_goals`,
 *   `projects`, `tasks`, and `events` (note: `tasks:read` is also used by GET /api/muse/tasks)
 */
export const STUDY_SCOPES = ['study:write', 'study:read'] as const;

export type StudyScope = (typeof STUDY_SCOPES)[number];

export const PLANNING_RESOURCES = [
  'periods',
  'goals',
  'non_goals',
  'projects',
  'tasks',
  'events',
] as const;

export type PlanningResource = (typeof PLANNING_RESOURCES)[number];

export const PLANNING_ACTIONS = ['read', 'write', 'delete'] as const;

export type PlanningAction = (typeof PLANNING_ACTIONS)[number];

export const PLANNING_SUMMARY_SCOPES = [
  'planning:read',
  'planning:write',
  'planning:delete',
] as const;

export type PlanningSummaryScope = (typeof PLANNING_SUMMARY_SCOPES)[number];

export type PlanningResourceScope = `${PlanningResource}:${PlanningAction}`;

export const PLANNING_RESOURCE_SCOPES = [
  'periods:read',
  'periods:write',
  'periods:delete',
  'goals:read',
  'goals:write',
  'goals:delete',
  'non_goals:read',
  'non_goals:write',
  'non_goals:delete',
  'projects:read',
  'projects:write',
  'projects:delete',
  'tasks:read',
  'tasks:write',
  'tasks:delete',
  'events:read',
  'events:write',
  'events:delete',
] as const satisfies readonly PlanningResourceScope[];

export const API_TOKEN_SCOPES = [
  ...STUDY_SCOPES,
  ...PLANNING_SUMMARY_SCOPES,
  ...PLANNING_RESOURCE_SCOPES,
] as const;

export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

/** Scopes granted when a token is issued without specifying `scopes`. */
export const DEFAULT_API_TOKEN_SCOPES: readonly ApiTokenScope[] = ['study:write'];

const ALLOWED_SCOPE_SET: ReadonlySet<string> = new Set(API_TOKEN_SCOPES);
const PLANNING_RESOURCE_SET: ReadonlySet<string> = new Set(PLANNING_RESOURCES);
const PLANNING_ACTION_SET: ReadonlySet<string> = new Set(PLANNING_ACTIONS);

export function isApiTokenScope(value: unknown): value is ApiTokenScope {
  return typeof value === 'string' && ALLOWED_SCOPE_SET.has(value);
}

/** Builds the per-table planning scope string `<resource>:<action>`. */
export function planningResourceScope(
  resource: PlanningResource,
  action: PlanningAction
): PlanningResourceScope {
  return `${resource}:${action}`;
}

/** Builds the summary planning scope string `planning:<action>`. */
export function planningSummaryScope(action: PlanningAction): PlanningSummaryScope {
  return `planning:${action}`;
}

/**
 * Returns the allowed scopes `[<resource>:<action>, planning:<action>]` for a planning operation.
 */
export function getRequiredPlanningScopes(
  resource: PlanningResource,
  action: PlanningAction
): [PlanningResourceScope, PlanningSummaryScope] {
  return [planningResourceScope(resource, action), planningSummaryScope(action)];
}

/**
 * Checks whether `scopes` authorizes `action` on `resource`.
 * Passes if `scopes` includes `*`, `<resource>:<action>`, or `planning:<action>`.
 */
export function hasPlanningScope(
  scopes: readonly string[],
  resource: PlanningResource,
  action: PlanningAction
): boolean {
  if (!PLANNING_RESOURCE_SET.has(resource) || !PLANNING_ACTION_SET.has(action)) {
    return false;
  }
  return (
    scopes.includes('*') ||
    scopes.includes(planningResourceScope(resource, action)) ||
    scopes.includes(planningSummaryScope(action))
  );
}

/**
 * Toggles `scope` in `current` for the settings UI.
 * Always returns a new array in the canonical `API_TOKEN_SCOPES` order (no duplicates).
 */
export function toggleScope(
  current: readonly ApiTokenScope[],
  scope: ApiTokenScope
): ApiTokenScope[] {
  const next = new Set(current);
  if (next.has(scope)) {
    next.delete(scope);
  } else {
    next.add(scope);
  }
  return API_TOKEN_SCOPES.filter((s) => next.has(s));
}

export type ParseScopesResult =
  | { ok: true; scopes: ApiTokenScope[] }
  | { ok: false };

/**
 * Validates the `scopes` field of a token issuance request.
 * - `undefined` -> default scopes (`study:write`)
 * - non-empty array of allowed scopes -> de-duplicated scopes (order preserved)
 * - anything else (non-array, empty array, unknown or non-string entries) -> invalid
 */
export function parseRequestedScopes(raw: unknown): ParseScopesResult {
  if (raw === undefined) {
    return { ok: true, scopes: [...DEFAULT_API_TOKEN_SCOPES] };
  }

  if (!Array.isArray(raw) || raw.length === 0 || !raw.every(isApiTokenScope)) {
    return { ok: false };
  }

  return { ok: true, scopes: Array.from(new Set(raw)) };
}
