import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
  updateEq: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock('server-only', () => ({}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {} })),
}));

vi.mock('@/utils/supabase/server', () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser } }),
}));

vi.mock('@/utils/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          is: () => ({
            maybeSingle: mocks.maybeSingle,
          }),
        }),
      }),
      update: () => ({
        eq: mocks.updateEq,
      }),
    }),
  }),
}));

import { hasRequiredScope, resolveStudyAuth } from '../auth';

function bearerRequest(token = 'lifeos_test'): Request {
  return new Request('http://localhost/api/test', {
    headers: { authorization: `Bearer ${token}` },
  });
}

describe('hasRequiredScope', () => {
  it('passes when neither requiredScope nor requiredScopes is provided', () => {
    expect(hasRequiredScope([])).toBe(true);
    expect(hasRequiredScope(['study:read'], {})).toBe(true);
  });

  it('supports single requiredScope and wildcard *', () => {
    expect(hasRequiredScope(['study:write'], { requiredScope: 'study:write' })).toBe(true);
    expect(hasRequiredScope(['*'], { requiredScope: 'study:write' })).toBe(true);
    expect(hasRequiredScope(['study:read'], { requiredScope: 'study:write' })).toBe(false);
  });

  it('passes when ANY scope in requiredScopes matches, or wildcard * is present', () => {
    const opts = { requiredScopes: ['tasks:read', 'planning:read'] };
    expect(hasRequiredScope(['tasks:read'], opts)).toBe(true);
    expect(hasRequiredScope(['planning:read'], opts)).toBe(true);
    expect(hasRequiredScope(['*'], opts)).toBe(true);
    expect(hasRequiredScope(['tasks:write'], opts)).toBe(false);
    expect(hasRequiredScope(['planning:write'], opts)).toBe(false);
    expect(hasRequiredScope([], opts)).toBe(false);
  });
});

describe('resolveStudyAuth', () => {
  beforeEach(() => {
    mocks.maybeSingle.mockReset();
    mocks.updateEq.mockReset().mockResolvedValue({ error: null });
    mocks.getUser.mockReset();
  });

  it('accepts existing single requiredScope callers unchanged', async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { id: 'tok-1', user_id: 'user-1', scopes: ['study:write'] },
      error: null,
    });

    const res = await resolveStudyAuth(bearerRequest(), { requiredScope: 'study:write' });
    expect(res).toEqual({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
      tokenId: 'tok-1',
      scopes: ['study:write'],
    });
  });

  it('returns 403 when single requiredScope is missing', async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { id: 'tok-1', user_id: 'user-1', scopes: ['study:read'] },
      error: null,
    });

    const res = await resolveStudyAuth(bearerRequest(), { requiredScope: 'study:write' });
    expect(res).toEqual({ ok: false, status: 403, error: 'Insufficient token scope' });
    expect(mocks.updateEq).not.toHaveBeenCalled();
  });

  it('accepts bearer token matching any of requiredScopes', async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { id: 'tok-2', user_id: 'user-1', scopes: ['planning:read'] },
      error: null,
    });

    const res = await resolveStudyAuth(bearerRequest(), {
      requiredScopes: ['tasks:read', 'planning:read'],
    });
    expect(res).toEqual({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
      tokenId: 'tok-2',
      scopes: ['planning:read'],
    });
  });

  it('accepts wildcard * for requiredScopes', async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { id: 'tok-3', user_id: 'user-1', scopes: ['*'] },
      error: null,
    });

    const res = await resolveStudyAuth(bearerRequest(), {
      requiredScopes: ['tasks:read', 'planning:read'],
    });
    expect(res).toEqual({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
      tokenId: 'tok-3',
      scopes: ['*'],
    });
  });

  it('returns 403 when none of requiredScopes is present', async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { id: 'tok-4', user_id: 'user-1', scopes: ['planning:write'] },
      error: null,
    });

    const res = await resolveStudyAuth(bearerRequest(), {
      requiredScopes: ['tasks:read', 'planning:read'],
    });
    expect(res).toEqual({ ok: false, status: 403, error: 'Insufficient token scope' });
    expect(mocks.updateEq).not.toHaveBeenCalled();
  });
});
