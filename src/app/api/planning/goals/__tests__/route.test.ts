import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  listGoals: vi.fn(),
  createGoal: vi.fn(),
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
    listGoals: mocks.listGoals,
    createGoal: mocks.createGoal,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PERIOD_ID = '22222222-2222-2222-2222-222222222222';
const GOAL_ID = '44444444-4444-4444-4444-444444444444';
const TOKEN_ID = '66666666-6666-6666-6666-666666666666';

const GOAL = {
  id: GOAL_ID,
  period_id: PERIOD_ID,
  title: 'Finish Step 6',
  deadline: '2026-12-20',
  priority: 'P0' as const,
  notes: 'Include tests',
  status: 'todo' as const,
};

const BEARER = { authorization: 'Bearer lifeos_test_token' };

function makeGetRequest(query = '', headers?: Record<string, string>): Request {
  const url = `http://localhost/api/planning/goals${query ? `?${query}` : ''}`;
  return new Request(url, { method: 'GET', headers });
}

function makePostRequest(body: string, headers: Record<string, string> = BEARER): Request {
  return new Request('http://localhost/api/planning/goals', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.resolveStudyAuth.mockReset();
  mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
  mocks.listGoals.mockReset();
  mocks.createGoal.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('GET /api/planning/goals', () => {
  it('returns 401 without Authorization header', async () => {
    const res = await GET(makeGetRequest());

    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('returns 403 when token lacks goals:read or planning:read', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Insufficient token scope',
    });

    const res = await GET(makeGetRequest('', BEARER));

    expect(res.status).toBe(403);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Forbidden' });
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['goals:read', 'planning:read'],
    });
  });

  it.each(['goals:read', 'planning:read'])(
    'returns 200 with goals list for %s scope and forwards filters',
    async (scope) => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
        tokenId: TOKEN_ID,
        scopes: [scope],
      });
      mocks.listGoals.mockResolvedValue({ ok: true, goals: [GOAL] });

      const res = await GET(
        makeGetRequest(`period_id=${PERIOD_ID}&status=todo,in-progress`, BEARER)
      );

      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ goals: [GOAL] });
      expect(mocks.listGoals).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, {
        period_id: PERIOD_ID,
        status: ['todo', 'in-progress'],
      });
    }
  );

  it('returns 400 on pending status, unknown query params, or invalid period_id', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['goals:read'],
    });

    const resPending = await GET(makeGetRequest('status=pending', BEARER));
    expect(resPending.status).toBe(400);
    expect(resPending.headers.get('Cache-Control')).toBe('no-store');

    const resUnknown = await GET(makeGetRequest('goal_id=' + GOAL_ID, BEARER));
    expect(resUnknown.status).toBe(400);

    const resBadPeriod = await GET(makeGetRequest('period_id=not-uuid', BEARER));
    expect(resBadPeriod.status).toBe(400);

    expect(mocks.listGoals).not.toHaveBeenCalled();
  });

  it('returns 500 without leaking internal details when admin client throws', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['goals:read'],
    });
    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY');
    });

    const res = await GET(makeGetRequest('', BEARER));
    const body = await res.text();

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(body).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(
      /SUPABASE_SERVICE_ROLE_KEY|lifeos_test_token/
    );
  });
});

describe('POST /api/planning/goals', () => {
  it('returns 401 without Authorization header and 403 for insufficient scope', async () => {
    const unauth = await POST(makePostRequest('{}', {}));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('Cache-Control')).toBe('no-store');

    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Insufficient scope',
    });
    const forbidden = await POST(makePostRequest('{}', BEARER));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['goals:write', 'planning:write'],
    });
  });

  it.each(['goals:write', 'planning:write'])(
    'returns 201 with created goal for %s scope',
    async (scope) => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
        tokenId: TOKEN_ID,
        scopes: [scope],
      });
      mocks.createGoal.mockResolvedValue({ ok: true, goal: GOAL });

      const res = await POST(
        makePostRequest(
          JSON.stringify({
            period_id: PERIOD_ID,
            title: '  Finish Step 6  ',
            notes: 'Include tests',
          })
        )
      );

      expect(res.status).toBe(201);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ goal: GOAL });
      expect(mocks.createGoal).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, {
        period_id: PERIOD_ID,
        title: 'Finish Step 6',
        deadline: null,
        priority: null,
        notes: 'Include tests',
        status: 'todo',
      });
    }
  );

  it('returns 400 on invalid JSON, unknown fields, pending status, or unowned period_id', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['goals:write'],
    });

    const badJson = await POST(makePostRequest('{bad'));
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get('Cache-Control')).toBe('no-store');

    const pendingStatus = await POST(
      makePostRequest(JSON.stringify({ period_id: PERIOD_ID, title: 'G', status: 'pending' }))
    );
    expect(pendingStatus.status).toBe(400);

    const unknownField = await POST(
      makePostRequest(JSON.stringify({ period_id: PERIOD_ID, title: 'G', extra: true }))
    );
    expect(unknownField.status).toBe(400);

    expect(mocks.createGoal).not.toHaveBeenCalled();

    mocks.createGoal.mockResolvedValue({
      ok: false,
      status: 400,
      details: [{ field: 'period_id', message: 'period_id does not reference an owned period' }],
    });
    const unownedPeriod = await POST(
      makePostRequest(JSON.stringify({ period_id: PERIOD_ID, title: 'G' }))
    );
    expect(unownedPeriod.status).toBe(400);
    expect(await unownedPeriod.json()).toEqual({
      error: 'Bad Request',
      details: [{ field: 'period_id', message: 'period_id does not reference an owned period' }],
    });
  });

  it('returns 500 when createGoal fails internally', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['goals:write'],
    });
    mocks.createGoal.mockResolvedValue({ ok: false, status: 500 });

    const res = await POST(
      makePostRequest(JSON.stringify({ period_id: PERIOD_ID, title: 'Goal' }))
    );

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Internal Server Error' });
  });
});

describe('other HTTP methods on /api/planning/goals', () => {
  it.each([
    ['PUT', PUT],
    ['PATCH', PATCH],
    ['DELETE', DELETE],
  ])('%s returns 405 with Allow: GET, POST and no-store', async (_name, handler) => {
    const res = await handler();

    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('GET, POST');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Method Not Allowed' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });
});
