import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  getPeriodById: vi.fn(),
  updatePeriod: vi.fn(),
  deletePeriod: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({ resolveStudyAuth: mocks.resolveStudyAuth }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock('@/lib/planning/periods-service', async () => {
  const actual = await vi.importActual<typeof import('@/lib/planning/periods-service')>(
    '@/lib/planning/periods-service'
  );
  return {
    ...actual,
    getPeriodById: mocks.getPeriodById,
    updatePeriod: mocks.updatePeriod,
    deletePeriod: mocks.deletePeriod,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PERIOD_ID = '22222222-2222-2222-2222-222222222222';
const ARCHIVE_ID = '33333333-3333-3333-3333-333333333333';
const TOKEN_ID = '44444444-4444-4444-4444-444444444444';

const PERIOD = {
  id: PERIOD_ID,
  name: '2026 Winter',
  start_date: '2026-12-01',
  end_date: '2026-12-31',
  notes: null,
};

const bearer = { authorization: 'Bearer lifeos_test_token' };

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function getReq(id = PERIOD_ID, headers: Record<string, string> = bearer) {
  return new Request(`http://localhost/api/planning/periods/${id}`, { method: 'GET', headers });
}

function patchReq(body: string, id = PERIOD_ID, headers: Record<string, string> = bearer) {
  return new Request(`http://localhost/api/planning/periods/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });
}

function deleteReq(id = PERIOD_ID, headers: Record<string, string> = bearer) {
  return new Request(`http://localhost/api/planning/periods/${id}`, { method: 'DELETE', headers });
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.resolveStudyAuth.mockReset();
  mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
  mocks.getPeriodById.mockReset();
  mocks.updatePeriod.mockReset();
  mocks.deletePeriod.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('GET /api/planning/periods/[id]', () => {
  it('returns 401 when Authorization header is missing', async () => {
    const res = await GET(getReq(PERIOD_ID, {}), ctx(PERIOD_ID));

    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns 403 when token lacks periods:read or planning:read', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'Forbidden' });

    const res = await GET(getReq(), ctx(PERIOD_ID));

    expect(res.status).toBe(403);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['periods:read', 'planning:read'],
    });
  });

  it('returns 404 without calling service when id is not a valid UUID', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: USER_ID, method: 'bearer' });

    const res = await GET(getReq('not-a-uuid'), ctx('not-a-uuid'));

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Not Found' });
    expect(mocks.getPeriodById).not.toHaveBeenCalled();
  });

  it('returns 404 when period does not exist or belongs to another user', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: USER_ID, method: 'bearer' });
    mocks.getPeriodById.mockResolvedValue({ ok: false, kind: 'not_found' });

    const res = await GET(getReq(), ctx(PERIOD_ID));

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Not Found' });
  });

  it.each(['periods:read', 'planning:read'])('returns 200 { period } with %s scope', async (scope) => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: [scope],
    });
    mocks.getPeriodById.mockResolvedValue({ ok: true, period: PERIOD });

    const res = await GET(getReq(), ctx(PERIOD_ID));

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ period: PERIOD });
  });
});

describe('PATCH /api/planning/periods/[id]', () => {
  it('returns 401 without Authorization header and 403 on missing scope', async () => {
    const unauth = await PATCH(patchReq('{}', PERIOD_ID, {}), ctx(PERIOD_ID));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('Cache-Control')).toBe('no-store');

    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'Forbidden' });
    const forbidden = await PATCH(patchReq('{}'), ctx(PERIOD_ID));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['periods:write', 'planning:write'],
    });
  });

  it('returns 404 without calling service when id is not a valid UUID', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: USER_ID, method: 'bearer' });

    const res = await PATCH(patchReq('{"name":"X"}', 'bad-id'), ctx('bad-id'));

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.updatePeriod).not.toHaveBeenCalled();
  });

  it('returns 400 on empty {}, unknown fields, or null required fields', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: USER_ID, method: 'bearer' });

    const empty = await PATCH(patchReq('{}'), ctx(PERIOD_ID));
    expect(empty.status).toBe(400);
    expect(empty.headers.get('Cache-Control')).toBe('no-store');

    const unknown = await PATCH(patchReq('{"id":"x"}'), ctx(PERIOD_ID));
    expect(unknown.status).toBe(400);

    const nullStart = await PATCH(patchReq('{"start_date":null}'), ctx(PERIOD_ID));
    expect(nullStart.status).toBe(400);
    expect(mocks.updatePeriod).not.toHaveBeenCalled();
  });

  it('returns 400 when service reports date range validation failure against existing period', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: USER_ID, method: 'bearer' });
    mocks.updatePeriod.mockResolvedValue({
      ok: false,
      kind: 'validation',
      details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
    });

    const res = await PATCH(patchReq('{"start_date":"2027-01-01"}'), ctx(PERIOD_ID));

    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      error: 'Bad Request',
      details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
    });
  });

  it('returns 404 when period does not exist', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: USER_ID, method: 'bearer' });
    mocks.updatePeriod.mockResolvedValue({ ok: false, kind: 'not_found' });

    const res = await PATCH(patchReq('{"name":"Updated"}'), ctx(PERIOD_ID));

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it.each(['periods:write', 'planning:write'])('returns 200 { period } with %s scope', async (scope) => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: [scope],
    });
    mocks.updatePeriod.mockResolvedValue({ ok: true, period: { ...PERIOD, name: 'Updated' } });

    const res = await PATCH(patchReq('{"name":"  Updated  ","notes":null}'), ctx(PERIOD_ID));

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ period: { ...PERIOD, name: 'Updated' } });
    expect(mocks.updatePeriod).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, PERIOD_ID, {
      name: 'Updated',
      notes: null,
    });
  });
});

describe('DELETE /api/planning/periods/[id]', () => {
  it('returns 401 without Authorization header and 403 on missing scope', async () => {
    const unauth = await DELETE(deleteReq(PERIOD_ID, {}), ctx(PERIOD_ID));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('Cache-Control')).toBe('no-store');

    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'Forbidden' });
    const forbidden = await DELETE(deleteReq(), ctx(PERIOD_ID));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['periods:delete', 'planning:delete'],
    });
  });

  it('returns 404 without calling service when id is not a valid UUID', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      tokenId: TOKEN_ID,
      method: 'bearer',
    });

    const res = await DELETE(deleteReq('bad-id'), ctx('bad-id'));

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.deletePeriod).not.toHaveBeenCalled();
  });

  it('returns 404 when period is missing or owned by another user', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      tokenId: TOKEN_ID,
      method: 'bearer',
    });
    mocks.deletePeriod.mockResolvedValue({ ok: false, kind: 'not_found' });

    const res = await DELETE(deleteReq(), ctx(PERIOD_ID));

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns 409 Conflict with child counts when period has child records', async () => {
    const children = { goals: 1, non_goals: 0, projects: 3, tasks: 5 };
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      tokenId: TOKEN_ID,
      method: 'bearer',
    });
    mocks.deletePeriod.mockResolvedValue({ ok: false, kind: 'conflict', children });

    const res = await DELETE(deleteReq(), ctx(PERIOD_ID));

    expect(res.status).toBe(409);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Conflict', children });
  });

  it.each(['periods:delete', 'planning:delete'])(
    'returns 200 { deleted: { id, archive_id } } with %s scope',
    async (scope) => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        tokenId: TOKEN_ID,
        method: 'bearer',
        scopes: [scope],
      });
      mocks.deletePeriod.mockResolvedValue({
        ok: true,
        deleted: { id: PERIOD_ID, archive_id: ARCHIVE_ID },
      });

      const res = await DELETE(deleteReq(), ctx(PERIOD_ID));

      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ deleted: { id: PERIOD_ID, archive_id: ARCHIVE_ID } });
      expect(mocks.deletePeriod).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, PERIOD_ID, TOKEN_ID);
    }
  );

  it('returns 500 without leaking secrets when createAdminClient throws', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      tokenId: TOKEN_ID,
      method: 'bearer',
    });
    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY missing');
    });

    const res = await DELETE(deleteReq(), ctx(PERIOD_ID));
    const body = await res.text();

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(body).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  });
});

describe('other methods on /api/planning/periods/[id]', () => {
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
