/**
 * Scopes that can be granted to a Personal API Token (`public.api_tokens.scopes`).
 *
 * This module has no server-only dependencies so the settings UI can share the same list.
 * - `study:write`: Study punch-in / punch-out and edits (iOS Shortcuts / NFC)
 * - `study:read`: Study read access
 * - `tasks:read`: Read-only access to open tasks (Muse; see docs/muse/tasks-api.md)
 */
export const API_TOKEN_SCOPES = ['study:write', 'study:read', 'tasks:read'] as const;

export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

/** Scopes granted when a token is issued without specifying `scopes`. */
export const DEFAULT_API_TOKEN_SCOPES: readonly ApiTokenScope[] = ['study:write'];

const ALLOWED_SCOPE_SET: ReadonlySet<string> = new Set(API_TOKEN_SCOPES);

export function isApiTokenScope(value: unknown): value is ApiTokenScope {
  return typeof value === 'string' && ALLOWED_SCOPE_SET.has(value);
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
