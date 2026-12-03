import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({
  resolveStudyAuth: mocks.resolveStudyAuth,
}));

import { authenticatePlanningRequest } from '../auth';

function makeRequest(headers?: Record<string, string>): Request {
  return new Request('http://localhost/api/planning/tasks', {
    method: 'GET',
    headers,
  });
}

describe('authenticatePlanningRequest', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.resolveStudyAuth.mockReset();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('returns 401 with no-store when Authorization header is missing without calling resolveStudyAuth', async () => {
    const result = await authenticatePlanningRequest(makeRequest(), 'tasks', 'read');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect(result.response.headers.get('Cache-Control')).toBe('no-store');
      expect(await result.response.json()).toEqual({ error: 'Unauthorized' });
    }
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('passes resource and summary scopes to resolveStudyAuth', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
      tokenId: 'tok-1',
      scopes: ['tasks:write'],
    });

    const result = await authenticatePlanningRequest(
      makeRequest({ authorization: 'Bearer lifeos_tok' }),
      'tasks',
      'write'
    );

    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['tasks:write', 'planning:write'],
    });
    expect(result).toEqual({
      ok: true,
      userId: 'user-1',
      tokenId: 'tok-1',
      scopes: ['tasks:write'],
    });
  });

  it('defaults missing tokenId to null and missing scopes to empty array', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
    });

    const result = await authenticatePlanningRequest(
      makeRequest({ authorization: 'Bearer lifeos_tok' }),
      'non_goals',
      'delete'
    );

    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['non_goals:delete', 'planning:delete'],
    });
    expect(result).toEqual({
      ok: true,
      userId: 'user-1',
      tokenId: null,
      scopes: [],
    });
  });

  it('maps 401 failures to fixed Unauthorized body without leaking auth.error', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 401,
      error: 'Invalid Authorization header format',
    });

    const result = await authenticatePlanningRequest(
      makeRequest({ authorization: 'Basic abc' }),
      'tasks',
      'read'
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect(result.response.headers.get('Cache-Control')).toBe('no-store');
      expect(await result.response.json()).toEqual({ error: 'Unauthorized' });
    }
  });

  it('maps 403 failures to fixed Forbidden body with no-store without leaking auth.error', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Insufficient token scope',
    });

    const result = await authenticatePlanningRequest(
      makeRequest({ authorization: 'Bearer lifeos_tok' }),
      'periods',
      'delete'
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(403);
      expect(result.response.headers.get('Cache-Control')).toBe('no-store');
      expect(await result.response.json()).toEqual({ error: 'Forbidden' });
    }
  });

  it('defensively rejects non-bearer auth results with 401', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'session',
    });

    const result = await authenticatePlanningRequest(
      makeRequest({ authorization: 'Bearer lifeos_tok' }),
      'tasks',
      'read'
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect(result.response.headers.get('Cache-Control')).toBe('no-store');
      expect(await result.response.json()).toEqual({ error: 'Unauthorized' });
    }
  });

  it('returns 500 Internal Server Error and logs without leaking sensitive exception details', async () => {
    mocks.resolveStudyAuth.mockRejectedValue(
      new Error('Missing SUPABASE_SERVICE_ROLE_KEY while querying api_tokens')
    );

    const result = await authenticatePlanningRequest(
      makeRequest({ authorization: 'Bearer lifeos_secret_token' }),
      'tasks',
      'read'
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(500);
      expect(result.response.headers.get('Cache-Control')).toBe('no-store');
      const body = await result.response.text();
      expect(body).toBe(JSON.stringify({ error: 'Internal Server Error' }));
      expect(body).not.toMatch(/SUPABASE|api_tokens|lifeos_secret_token/);
    }
    const logged = JSON.stringify(consoleError.mock.calls);
    expect(logged).toContain('Error');
    expect(logged).not.toMatch(/SUPABASE|api_tokens|lifeos_secret_token/);
  });
});
