import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  getNonGoalById: vi.fn(),
  updateNonGoal: vi.fn(),
  deleteNonGoal: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({ resolveStudyAuth: mocks.resolveStudyAuth }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock('@/lib/planning/non-goals-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/planning/non-goals-service')>();
  return {
    ...actual,
    getNonGoalById: mocks.getNonGoalById,
    updateNonGoal: mocks.updateNonGoal,
    deleteNonGoal: mocks.deleteNonGoal,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const TOKEN_ID = '22222222-2222-2222-2222-222222222222';
const PERIOD_ID = '33333333-3333-3333-3333-333333333333';
const NON_GOAL_ID = '55555555-5555-5555-5555-555555555555';

const NON_GOAL = {
  id: NON_GOAL_ID,
  period_id: PERIOD_ID,
  title: 'No side quests',
  notes: null,
};

const bearer = { authorization: 'Bearer lifeos_test_token' };

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function req(method: string, body?: unknown, headers: Record<string, string> = bearer) {
  return new Request(`http://localhost/api/planning/non-goals/${NON_GOAL_ID}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json', ...headers } : headers,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

describe('/api/planning/non-goals/[id] route', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.resolveStudyAuth.mockReset();
    mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
    mocks.getNonGoalById.mockReset();
    mocks.updateNonGoal.mockReset();
    mocks.deleteNonGoal.mockReset();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('returns 401 when Authorization header is missing and 403 on insufficient scope', async () => {
    const unauth = await GET(req('GET', undefined, {}), ctx(NON_GOAL_ID));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();

    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'nope' });
    const forbidden = await DELETE(req('DELETE'), ctx(NON_GOAL_ID));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['non_goals:delete', 'planning:delete'],
    });
  });

  it('returns 404 without querying DB when id is not a valid UUID', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
    });

    for (const [fn, method, body] of [
      [GET, 'GET', undefined],
      [PATCH, 'PATCH', { title: 'Updated' }],
      [DELETE, 'DELETE', undefined],
    ] as const) {
      const res = await fn(req(method, body), ctx('not-a-uuid'));
      expect(res.status).toBe(404);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ error: 'Not Found' });
    }
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it('GET returns 200 { non_goal } or 404 when not found / other user', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['non_goals:read'],
    });
    mocks.getNonGoalById.mockResolvedValueOnce({ ok: true, status: 'found', nonGoal: NON_GOAL });

    const okRes = await GET(req('GET'), ctx(NON_GOAL_ID));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await okRes.json()).toEqual({ non_goal: NON_GOAL });

    mocks.getNonGoalById.mockResolvedValueOnce({ ok: true, status: 'not_found' });
    const notFoundRes = await GET(req('GET'), ctx(NON_GOAL_ID));
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get('Cache-Control')).toBe('no-store');
  });

  it('PATCH updates fields, rejects empty/{} or null title, and handles 400/404/200', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['planning:write'],
    });

    const emptyRes = await PATCH(req('PATCH', {}), ctx(NON_GOAL_ID));
    expect(emptyRes.status).toBe(400);
    expect(mocks.updateNonGoal).not.toHaveBeenCalled();

    const nullTitleRes = await PATCH(req('PATCH', { title: null }), ctx(NON_GOAL_ID));
    expect(nullTitleRes.status).toBe(400);

    mocks.updateNonGoal.mockResolvedValueOnce({
      ok: true,
      status: 'updated',
      nonGoal: { ...NON_GOAL, title: 'Trimmed' },
    });
    const okRes = await PATCH(req('PATCH', { title: '  Trimmed  ' }), ctx(NON_GOAL_ID));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await okRes.json()).toEqual({ non_goal: { ...NON_GOAL, title: 'Trimmed' } });
    expect(mocks.updateNonGoal).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, NON_GOAL_ID, {
      title: 'Trimmed',
    });

    mocks.updateNonGoal.mockResolvedValueOnce({ ok: true, status: 'not_found' });
    const notFoundRes = await PATCH(req('PATCH', { notes: null }), ctx(NON_GOAL_ID));
    expect(notFoundRes.status).toBe(404);
  });

  it('DELETE returns 200 { deleted } with archive_id or 404 or 500', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['non_goals:delete'],
    });

    mocks.deleteNonGoal.mockResolvedValueOnce({
      ok: true,
      status: 'deleted',
      deleted: { id: NON_GOAL_ID, archive_id: 'arch-1' },
    });
    const okRes = await DELETE(req('DELETE'), ctx(NON_GOAL_ID));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await okRes.json()).toEqual({ deleted: { id: NON_GOAL_ID, archive_id: 'arch-1' } });
    expect(mocks.deleteNonGoal).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, NON_GOAL_ID, TOKEN_ID);

    mocks.deleteNonGoal.mockResolvedValueOnce({ ok: true, status: 'not_found' });
    expect((await DELETE(req('DELETE'), ctx(NON_GOAL_ID))).status).toBe(404);

    mocks.deleteNonGoal.mockResolvedValueOnce({ ok: false, internalError: true });
    const errRes = await DELETE(req('DELETE'), ctx(NON_GOAL_ID));
    expect(errRes.status).toBe(500);
    expect(errRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await errRes.json()).toEqual({ error: 'Internal Server Error' });
  });

  it.each([
    ['POST', POST],
    ['PUT', PUT],
  ])('%s returns 405 with Allow: GET, PATCH, DELETE and no-store', async (_name, handler) => {
    const res = await handler();
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('GET, PATCH, DELETE');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Method Not Allowed' });
  });
});
