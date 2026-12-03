import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  listNonGoals: vi.fn(),
  createNonGoal: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({ resolveStudyAuth: mocks.resolveStudyAuth }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock('@/lib/planning/non-goals-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/planning/non-goals-service')>();
  return {
    ...actual,
    listNonGoals: mocks.listNonGoals,
    createNonGoal: mocks.createNonGoal,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PERIOD_ID = '33333333-3333-3333-3333-333333333333';
const NON_GOAL_ID = '55555555-5555-5555-5555-555555555555';

const NON_GOAL = {
  id: NON_GOAL_ID,
  period_id: PERIOD_ID,
  title: 'No side quests',
  notes: 'Stay focused',
};

const bearer = { authorization: 'Bearer lifeos_test_token' };

function getReq(query = '', headers?: Record<string, string>) {
  return new Request(`http://localhost/api/planning/non-goals${query}`, {
    method: 'GET',
    headers,
  });
}

function postReq(body: unknown, headers: Record<string, string> = bearer) {
  return new Request('http://localhost/api/planning/non-goals', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('/api/planning/non-goals route', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.resolveStudyAuth.mockReset();
    mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
    mocks.listNonGoals.mockReset();
    mocks.createNonGoal.mockReset();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  describe('auth and scopes', () => {
    it('returns 401 with no-store when Authorization header is missing', async () => {
      const res = await GET(getReq());
      expect(res.status).toBe(401);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ error: 'Unauthorized' });
      expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
    });

    it('returns 403 with no-store when scope is insufficient on GET/POST', async () => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: false,
        status: 403,
        error: 'Insufficient token scope',
      });

      const getRes = await GET(getReq('', bearer));
      expect(getRes.status).toBe(403);
      expect(getRes.headers.get('Cache-Control')).toBe('no-store');
      expect(await getRes.json()).toEqual({ error: 'Forbidden' });
      expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
        requiredScopes: ['non_goals:read', 'planning:read'],
      });

      const postRes = await POST(postReq({ period_id: PERIOD_ID, title: 'x' }));
      expect(postRes.status).toBe(403);
      expect(postRes.headers.get('Cache-Control')).toBe('no-store');
      expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
        requiredScopes: ['non_goals:write', 'planning:write'],
      });
    });
  });

  describe('GET /api/planning/non-goals', () => {
    it.each([['non_goals:read'], ['planning:read']])(
      'returns 200 { non_goals } with %s scope and optional period_id filter',
      async (scope) => {
        mocks.resolveStudyAuth.mockResolvedValue({
          ok: true,
          userId: USER_ID,
          method: 'bearer',
          tokenId: 'tok-1',
          scopes: [scope],
        });
        mocks.listNonGoals.mockResolvedValue({ ok: true, nonGoals: [NON_GOAL] });

        const res = await GET(getReq(`?period_id=${PERIOD_ID}`, bearer));

        expect(res.status).toBe(200);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ non_goals: [NON_GOAL] });
        expect(mocks.listNonGoals).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, {
          period_id: PERIOD_ID,
        });
      }
    );

    it('returns 400 for unknown or invalid query parameters', async () => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
      });

      const unknownRes = await GET(getReq('?foo=bar', bearer));
      expect(unknownRes.status).toBe(400);
      expect(unknownRes.headers.get('Cache-Control')).toBe('no-store');
      expect(mocks.listNonGoals).not.toHaveBeenCalled();

      const badUuidRes = await GET(getReq('?period_id=bad', bearer));
      expect(badUuidRes.status).toBe(400);
      expect(badUuidRes.headers.get('Cache-Control')).toBe('no-store');
      expect(mocks.listNonGoals).not.toHaveBeenCalled();
    });

    it('returns fixed 500 without leaking secrets when admin client throws', async () => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
      });
      mocks.createAdminClient.mockImplementation(() => {
        throw new Error('Missing environment variable: SUPABASE_SERVICE_ROLE_KEY');
      });

      const res = await GET(getReq('', bearer));
      const body = await res.text();
      expect(res.status).toBe(500);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(body).toBe(JSON.stringify({ error: 'Internal Server Error' }));
      expect(body).not.toMatch(/SUPABASE|Missing/);
      expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(
        /SUPABASE|Missing|lifeos_test_token/
      );
    });
  });

  describe('POST /api/planning/non-goals', () => {
    beforeEach(() => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
        tokenId: 'tok-1',
        scopes: ['non_goals:write'],
      });
    });

    it.each([['non_goals:write'], ['planning:write']])(
      'returns 201 { non_goal } with %s scope',
      async (scope) => {
        mocks.resolveStudyAuth.mockResolvedValue({
          ok: true,
          userId: USER_ID,
          method: 'bearer',
          scopes: [scope],
        });
        mocks.createNonGoal.mockResolvedValue({ ok: true, nonGoal: NON_GOAL });

        const res = await POST(
          postReq({ period_id: PERIOD_ID, title: '  No side quests  ', notes: 'Stay focused' })
        );

        expect(res.status).toBe(201);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ non_goal: NON_GOAL });
        expect(mocks.createNonGoal).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, {
          period_id: PERIOD_ID,
          title: 'No side quests',
          notes: 'Stay focused',
        });
      }
    );

    it('returns 400 for invalid JSON, unknown fields, or unowned period_id', async () => {
      const invalidJson = await POST(postReq('{bad'));
      expect(invalidJson.status).toBe(400);
      expect(invalidJson.headers.get('Cache-Control')).toBe('no-store');

      const unknownField = await POST(
        postReq({ period_id: PERIOD_ID, title: 'Ok', extra: true })
      );
      expect(unknownField.status).toBe(400);

      mocks.createNonGoal.mockResolvedValue({
        ok: false,
        status: 400,
        details: [{ field: 'period_id', message: 'Referenced period does not exist' }],
      });
      const unownedPeriod = await POST(postReq({ period_id: PERIOD_ID, title: 'Ok' }));
      expect(unownedPeriod.status).toBe(400);
      expect(await unownedPeriod.json()).toEqual({
        error: 'Bad Request',
        details: [{ field: 'period_id', message: 'Referenced period does not exist' }],
      });
    });
  });

  describe('405 methods', () => {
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
    });
  });
});
