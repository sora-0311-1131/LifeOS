import { NextResponse } from 'next/server';

/**
 * Shared HTTP response and error-logging helpers for `/api/planning/*` routes.
 * Spec: docs/planning-api/spec.md §5, §7, §8.
 */

export const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

export interface ValidationDetail {
  field: string;
  message: string;
}

/**
 * Returns a JSON response with `Cache-Control: no-store` always enforced.
 */
export function planningJson(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: { ...extraHeaders, ...NO_STORE_HEADERS },
  });
}

export function planningBadRequest(details: readonly ValidationDetail[]): NextResponse {
  return planningJson({ error: 'Bad Request', details }, 400);
}

export function planningUnauthorized(): NextResponse {
  return planningJson({ error: 'Unauthorized' }, 401);
}

export function planningForbidden(): NextResponse {
  return planningJson({ error: 'Forbidden' }, 403);
}

export function planningNotFound(): NextResponse {
  return planningJson({ error: 'Not Found' }, 404);
}

export function planningMethodNotAllowed(allowedMethods: readonly string[]): NextResponse {
  return planningJson({ error: 'Method Not Allowed' }, 405, {
    Allow: allowedMethods.join(', '),
  });
}

export function planningConflict(body?: Record<string, unknown>): NextResponse {
  return planningJson(Object.assign({ error: 'Conflict' }, body, { error: 'Conflict' }), 409);
}

export function planningInternalError(): NextResponse {
  return planningJson({ error: 'Internal Server Error' }, 500);
}

/**
 * Logs only a fixed context message and the error's type name.
 * Never logs `err.message`, SQL, tokens, stack traces, or environment variable names.
 */
export function logPlanningError(context: string, err?: unknown): void {
  if (err === undefined) {
    console.error(`[planning] ${context}`);
    return;
  }
  const errorType = err instanceof Error ? err.name : 'unknown';
  console.error(`[planning] ${context}:`, errorType);
}
