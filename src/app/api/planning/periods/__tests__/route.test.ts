import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  listPeriods: vi.fn(),
  createPeriod: vi.fn(),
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
    listPeriods: mocks.listPeriods,
    createPeriod: mocks.createPeriod,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PERIOD = {
  id: '22222222-2222-2222-2222-222222222222',
  name: '2026 Winter',
  start_date: '2026-12-01',
  end_date: '2026-12-31',
  notes: null,
};

const bearer = { authorization: 'Bearer lifeos_test_token' };

function getReq(url = 'http://localhost/api/planning/periods', headers?: Record<string, string>) {
  return new Request(url, { method: 'GET', headers });
}

function postReq(body: string, headers: Record<string, string> = bearer) {
  return new Request('http://localhost/api/planning/periods', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.resolveStudyAuth.mockReset();
  mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
  mocks.listPeriods.mockReset();
  mocks.createPeriod.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('GET /api/planning/periods', () => {
  it('returns 401 when Authorization header is missing', async () => {
    const res = await GET(getReq());

    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('returns 403 when token lacks periods:read or planning:read', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'Insufficient scope' });

    const res = await GET(getReq(undefined, bearer));

    expect(res.status).toBe(403);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Forbidden' });
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['periods:read', 'planning:read'],
    });
  });

  it('returns 400 when any query parameter is passed', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['periods:read'],
    });

    const res = await GET(getReq('http://localhost/api/planning/periods?period_id=123', bearer));

    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      error: 'Bad Request',
      details: [{ field: 'period_id', message: 'Unknown query parameter' }],
    });
    expect(mocks.listPeriods).not.toHaveBeenCalled();
  });

  it.each(['periods:read', 'planning:read'])('returns 200 { periods } with %s scope', async (scope) => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: [scope],
    });
    mocks.listPeriods.mockResolvedValue({ ok: true, periods: [PERIOD] });

    const res = await GET(getReq(undefined, bearer));

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ periods: [PERIOD] });
    expect(mocks.listPeriods).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID);
  });

  it('returns 500 without leaking secrets when createAdminClient throws', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: USER_ID, method: 'bearer' });
    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY');
    });

    const res = await GET(getReq(undefined, bearer));
    const body = await res.text();

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(body).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  });
});

describe('POST /api/planning/periods', () => {
  it('returns 401 without Authorization header', async () => {
    const res = await POST(postReq('{}', {}));

    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 403 when token lacks periods:write or planning:write', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'Forbidden' });

    const res = await POST(postReq('{}'));

    expect(res.status).toBe(403);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['periods:write', 'planning:write'],
    });
  });

  it('returns 400 for invalid JSON, missing fields, unknown fields, and start_date > end_date', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['periods:write'],
    });

    const badJson = await POST(postReq('{bad'));
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get('Cache-Control')).toBe('no-store');

    const badRange = await POST(
      postReq(
        JSON.stringify({
          name: 'Q1',
          start_date: '2026-04-01',
          end_date: '2026-03-31',
        })
      )
    );
    expect(badRange.status).toBe(400);
    expect(await badRange.json()).toEqual({
      error: 'Bad Request',
      details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
    });

    const unknownField = await POST(
      postReq(
        JSON.stringify({
          name: 'Q1',
          start_date: '2026-01-01',
          end_date: '2026-03-31',
          user_id: USER_ID,
        })
      )
    );
    expect(unknownField.status).toBe(400);
    expect(mocks.createPeriod).not.toHaveBeenCalled();
  });

  it.each(['periods:write', 'planning:write'])(
    'returns 201 { period } with %s scope',
    async (scope) => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
        scopes: [scope],
      });
      mocks.createPeriod.mockResolvedValue({ ok: true, period: PERIOD });

      const res = await POST(
        postReq(
          JSON.stringify({
            name: '  2026 Winter  ',
            start_date: '2026-12-01',
            end_date: '2026-12-31',
          })
        )
      );

      expect(res.status).toBe(201);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ period: PERIOD });
      expect(mocks.createPeriod).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, {
        name: '2026 Winter',
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        notes: null,
      });
    }
  );

  it('returns 500 when createPeriod fails', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: USER_ID, method: 'bearer' });
    mocks.createPeriod.mockResolvedValue({ ok: false, kind: 'internal' });

    const res = await POST(
      postReq(
        JSON.stringify({
          name: '2026 Winter',
          start_date: '2026-12-01',
          end_date: '2026-12-31',
        })
      )
    );

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Internal Server Error' });
  });
});

describe('other methods on /api/planning/periods', () => {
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
