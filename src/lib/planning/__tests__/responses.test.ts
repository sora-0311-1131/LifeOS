import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NO_STORE_HEADERS,
  logPlanningError,
  planningBadRequest,
  planningConflict,
  planningForbidden,
  planningInternalError,
  planningJson,
  planningMethodNotAllowed,
  planningNotFound,
  planningUnauthorized,
} from '../responses';

describe('planning response helpers', () => {
  it('enforces Cache-Control: no-store on planningJson even if extraHeaders sets Cache-Control', async () => {
    const res = planningJson(
      { ok: true },
      201,
      { 'Cache-Control': 'public, max-age=3600', 'X-Custom': 'yes' }
    );

    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE_HEADERS['Cache-Control']);
    expect(res.headers.get('X-Custom')).toBe('yes');
    expect(await res.json()).toEqual({ ok: true });
  });

  it('returns 400 Bad Request with details and no-store', async () => {
    const details = [{ field: 'deadline', message: 'deadline must be a valid YYYY-MM-DD date' }];
    const res = planningBadRequest(details);

    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Bad Request', details });
  });

  it('returns 401 Unauthorized with no-store', async () => {
    const res = planningUnauthorized();

    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 403 Forbidden with no-store', async () => {
    const res = planningForbidden();

    expect(res.status).toBe(403);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Forbidden' });
  });

  it('returns 404 Not Found with no-store', async () => {
    const res = planningNotFound();

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Not Found' });
  });

  it('returns 405 Method Not Allowed with Allow header and no-store', async () => {
    const res = planningMethodNotAllowed(['GET', 'POST']);

    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('GET, POST');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Method Not Allowed' });
  });

  it('returns 409 Conflict with fixed error field, body, and no-store', async () => {
    const children = { goals: 1, non_goals: 0, projects: 3, tasks: 5 };
    const res = planningConflict({ children, error: 'overridden' });

    expect(res.status).toBe(409);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Conflict', children });
  });

  it('returns 500 Internal Server Error with no-store', async () => {
    const res = planningInternalError();

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Internal Server Error' });
  });
});

describe('logPlanningError', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs only context and Error.name without leaking message, SQL, tokens, or env vars', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    logPlanningError(
      'Failed to create task',
      new TypeError('select * from api_tokens; SUPABASE_SERVICE_ROLE_KEY=secret; Bearer lifeos_123')
    );

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('[planning] Failed to create task:', 'TypeError');
    const serialized = JSON.stringify(spy.mock.calls);
    expect(serialized).not.toMatch(/api_tokens|SUPABASE|secret|lifeos_123|select/);
  });

  it('logs unknown for non-Error thrown values', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    logPlanningError('Unexpected failure', { message: 'raw pg error', code: '42P01' });

    expect(spy).toHaveBeenCalledWith('[planning] Unexpected failure:', 'unknown');
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/raw pg error|42P01/);
  });

  it('logs only the context message when no error value is passed', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    logPlanningError('Service returned failure');

    expect(spy).toHaveBeenCalledWith('[planning] Service returned failure');
  });
});
