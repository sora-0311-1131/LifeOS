import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  getGoalById: vi.fn(),
  updateGoal: vi.fn(),
  deleteGoal: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({ resolveStudyAuth: mocks.resolveStudyAuth }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock('@/lib/planning/goals-service', async () => {
  const actual = await vi.importActual<typeof import('@/lib/planning/goals-service')>(
    '@/lib/planning/goals-service'
  );
  return {
    ...actual,
    getGoalById: mocks.getGoalById,
    updateGoal: mocks.updateGoal,
    deleteGoal: mocks.deleteGoal,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PERIOD_ID = '22222222-2222-2222-2222-222222222222';
const GOAL_ID = '44444444-4444-4444-4444-444444444444';
const ARCHIVE_ID = '55555555-5555-5555-5555-555555555555';
const TOKEN_ID = '66666666-6666-6666-6666-666666666666';

const GOAL = {
  id: GOAL_ID,
  period_id: PERIOD_ID,
  title: 'Finish Step 6',
  deadline: '2026-12-20',
  priority: 'P1' as const,
  notes: 'Some notes',
  status: 'in-progress' as const,
};

const BEARER = { authorization: 'Bearer lifeos_test_token' };

function makeContext(id = GOAL_ID) {
  return { params: Promise.resolve({ id }) };
}

function makeRequest(
  method: string,
  id = GOAL_ID,
  options?: { body?: string; headers?: Record<string, string> }
): Request {
  return new Request(`http://localhost/api/planning/goals/${id}`, {
    method,
    headers: options?.headers ?? BEARER,
    body: options?.body,
  });
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.resolveStudyAuth.mockReset();
  mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
  mocks.getGoalById.mockReset();
  mocks.updateGoal.mockReset();
  mocks.deleteGoal.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('GET /api/planning/goals/[id]', () => {
  it('returns 401 without Authorization header and 403 on insufficient scope', async () => {
    const unauth = await GET(makeRequest('GET', GOAL_ID, { headers: {} }), makeContext());
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('Cache-Control')).toBe('no-store');

    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Insufficient scope',
    });
    const forbidden = await GET(makeRequest('GET'), makeContext());
    expect(forbidden.status).toBe(403);
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['goals:read', 'planning:read'],
    });
  });

  it('returns 404 without querying DB when id is not a valid UUID', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['goals:read'],
    });

    const res = await GET(makeRequest('GET', 'not-a-uuid'), makeContext('not-a-uuid'));

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Not Found' });
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
    expect(mocks.getGoalById).not.toHaveBeenCalled();
  });

  it('returns 200 with goal or 404 when missing/other-user', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['planning:read'],
    });
    mocks.getGoalById.mockResolvedValueOnce({ ok: true, goal: GOAL });

    const okRes = await GET(makeRequest('GET'), makeContext());
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await okRes.json()).toEqual({ goal: GOAL });
    expect(mocks.getGoalById).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, GOAL_ID);

    mocks.getGoalById.mockResolvedValueOnce({ ok: false, status: 404 });
    const notFoundRes = await GET(makeRequest('GET'), makeContext());
    expect(notFoundRes.status).toBe(404);
    expect(await notFoundRes.json()).toEqual({ error: 'Not Found' });
  });
});

describe('PATCH /api/planning/goals/[id]', () => {
  it('returns 401 without Authorization header and 403 on insufficient scope', async () => {
    const unauth = await PATCH(
      makeRequest('PATCH', GOAL_ID, { headers: {}, body: '{}' }),
      makeContext()
    );
    expect(unauth.status).toBe(401);

    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Insufficient scope',
    });
    const forbidden = await PATCH(
      makeRequest('PATCH', GOAL_ID, { body: '{}' }),
      makeContext()
    );
    expect(forbidden.status).toBe(403);
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['goals:write', 'planning:write'],
    });
  });

  it('returns 404 without reading body or querying DB for non-UUID id', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['goals:write'],
    });

    const res = await PATCH(
      makeRequest('PATCH', 'invalid', { body: '{invalid json' }),
      makeContext('invalid')
    );

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.updateGoal).not.toHaveBeenCalled();
  });

  it('returns 400 for empty patch, unknown fields, pending status, or null on required fields', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['goals:write'],
    });

    expect(
      (await PATCH(makeRequest('PATCH', GOAL_ID, { body: '{}' }), makeContext())).status
    ).toBe(400);
    expect(
      (
        await PATCH(
          makeRequest('PATCH', GOAL_ID, { body: JSON.stringify({ status: 'pending' }) }),
          makeContext()
        )
      ).status
    ).toBe(400);
    expect(
      (
        await PATCH(
          makeRequest('PATCH', GOAL_ID, { body: JSON.stringify({ title: null }) }),
          makeContext()
        )
      ).status
    ).toBe(400);
    expect(
      (
        await PATCH(
          makeRequest('PATCH', GOAL_ID, { body: JSON.stringify({ user_id: USER_ID }) }),
          makeContext()
        )
      ).status
    ).toBe(400);
    expect(mocks.updateGoal).not.toHaveBeenCalled();
  });

  it('returns 200 on valid update, 404 when missing, and 400 on unowned period_id', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['planning:write'],
    });

    mocks.updateGoal.mockResolvedValueOnce({ ok: true, goal: GOAL });
    const okRes = await PATCH(
      makeRequest('PATCH', GOAL_ID, {
        body: JSON.stringify({ title: '  Finish Step 6  ', deadline: null }),
      }),
      makeContext()
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await okRes.json()).toEqual({ goal: GOAL });
    expect(mocks.updateGoal).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, GOAL_ID, {
      title: 'Finish Step 6',
      deadline: null,
    });

    mocks.updateGoal.mockResolvedValueOnce({ ok: false, status: 404 });
    const missingRes = await PATCH(
      makeRequest('PATCH', GOAL_ID, { body: JSON.stringify({ status: 'done' }) }),
      makeContext()
    );
    expect(missingRes.status).toBe(404);

    mocks.updateGoal.mockResolvedValueOnce({
      ok: false,
      status: 400,
      details: [{ field: 'period_id', message: 'period_id does not reference an owned period' }],
    });
    const badRefRes = await PATCH(
      makeRequest('PATCH', GOAL_ID, { body: JSON.stringify({ period_id: PERIOD_ID }) }),
      makeContext()
    );
    expect(badRefRes.status).toBe(400);
  });
});

describe('DELETE /api/planning/goals/[id]', () => {
  it('returns 401 without Authorization header and 403 on insufficient scope', async () => {
    const unauth = await DELETE(makeRequest('DELETE', GOAL_ID, { headers: {} }), makeContext());
    expect(unauth.status).toBe(401);

    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Insufficient scope',
    });
    const forbidden = await DELETE(makeRequest('DELETE'), makeContext());
    expect(forbidden.status).toBe(403);
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['goals:delete', 'planning:delete'],
    });
  });

  it('returns 404 without calling service for non-UUID id', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['goals:delete'],
    });

    const res = await DELETE(makeRequest('DELETE', 'bad'), makeContext('bad'));

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.deleteGoal).not.toHaveBeenCalled();
  });

  it.each(['goals:delete', 'planning:delete'])(
    'returns 200 with deleted archive metadata for %s scope',
    async (scope) => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
        tokenId: TOKEN_ID,
        scopes: [scope],
      });
      mocks.deleteGoal.mockResolvedValue({
        ok: true,
        deleted: { id: GOAL_ID, archive_id: ARCHIVE_ID },
      });

      const res = await DELETE(makeRequest('DELETE'), makeContext());

      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ deleted: { id: GOAL_ID, archive_id: ARCHIVE_ID } });
      expect(mocks.deleteGoal).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, GOAL_ID, TOKEN_ID);
    }
  );

  it('returns 404 when missing and 500 without leaking on internal error', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['goals:delete'],
    });

    mocks.deleteGoal.mockResolvedValueOnce({ ok: false, status: 404 });
    const notFoundRes = await DELETE(makeRequest('DELETE'), makeContext());
    expect(notFoundRes.status).toBe(404);

    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY');
    });
    const errRes = await DELETE(makeRequest('DELETE'), makeContext());
    const body = await errRes.text();
    expect(errRes.status).toBe(500);
    expect(errRes.headers.get('Cache-Control')).toBe('no-store');
    expect(body).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(
      /SUPABASE_SERVICE_ROLE_KEY|lifeos_test_token/
    );
  });
});

describe('other HTTP methods on /api/planning/goals/[id]', () => {
  it.each([
    ['POST', POST],
    ['PUT', PUT],
  ])('%s returns 405 with Allow: GET, PATCH, DELETE and no-store', async (_name, handler) => {
    const res = await handler();

    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('GET, PATCH, DELETE');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Method Not Allowed' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });
});
