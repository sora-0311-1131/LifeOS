import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  listEvents: vi.fn(),
  createEvent: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({ resolveStudyAuth: mocks.resolveStudyAuth }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock('@/lib/planning/events-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/planning/events-service')>();
  return {
    ...actual,
    listEvents: mocks.listEvents,
    createEvent: mocks.createEvent,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const EVENT_ID = '66666666-6666-6666-6666-666666666666';

const EVENT = {
  id: EVENT_ID,
  title: 'Sprint Review',
  date: '2026-12-15',
  notes: 'Demo ready',
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const bearer = { authorization: 'Bearer lifeos_test_token' };

function getReq(query = '', headers?: Record<string, string>) {
  return new Request(`http://localhost/api/planning/events${query}`, {
    method: 'GET',
    headers,
  });
}

function postReq(body: unknown, headers: Record<string, string> = bearer) {
  return new Request('http://localhost/api/planning/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('/api/planning/events route', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.resolveStudyAuth.mockReset();
    mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
    mocks.listEvents.mockReset();
    mocks.createEvent.mockReset();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('returns 401 without Authorization header and 403 when scope is insufficient', async () => {
    const unauth = await GET(getReq());
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();

    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'nope' });
    const forbidden = await POST(postReq({ title: 'x', date: '2026-12-15' }));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['events:write', 'planning:write'],
    });
  });

  describe('GET /api/planning/events', () => {
    it.each([['events:read'], ['planning:read']])(
      'returns 200 { events } with %s scope and from/to filters',
      async (scope) => {
        mocks.resolveStudyAuth.mockResolvedValue({
          ok: true,
          userId: USER_ID,
          method: 'bearer',
          scopes: [scope],
        });
        mocks.listEvents.mockResolvedValue({ ok: true, events: [EVENT] });

        const res = await GET(getReq('?from=2026-12-01&to=2026-12-31', bearer));
        expect(res.status).toBe(200);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ events: [EVENT] });
        expect(mocks.listEvents).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, {
          from: '2026-12-01',
          to: '2026-12-31',
        });
      }
    );

    it('returns 400 when from > to (does NOT return empty list) or invalid/unknown params', async () => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
      });

      const rangeRes = await GET(getReq('?from=2026-12-20&to=2026-12-10', bearer));
      expect(rangeRes.status).toBe(400);
      expect(rangeRes.headers.get('Cache-Control')).toBe('no-store');
      expect(await rangeRes.json()).toEqual({
        error: 'Bad Request',
        details: [{ field: 'to', message: 'Start date must be on or before end date' }],
      });
      expect(mocks.listEvents).not.toHaveBeenCalled();

      const badDateRes = await GET(getReq('?from=2026-02-30', bearer));
      expect(badDateRes.status).toBe(400);

      const unknownRes = await GET(getReq('?status=todo', bearer));
      expect(unknownRes.status).toBe(400);
    });

    it('returns 500 without leaking secrets when admin client throws', async () => {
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

  describe('POST /api/planning/events', () => {
    it.each([['events:write'], ['planning:write']])(
      'returns 201 { event } with %s scope',
      async (scope) => {
        mocks.resolveStudyAuth.mockResolvedValue({
          ok: true,
          userId: USER_ID,
          method: 'bearer',
          scopes: [scope],
        });
        mocks.createEvent.mockResolvedValue({ ok: true, event: EVENT });

        const res = await POST(
          postReq({ title: '  Sprint Review  ', date: '2026-12-15', notes: 'Demo ready' })
        );
        expect(res.status).toBe(201);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ event: EVENT });
        expect(mocks.createEvent).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, {
          title: 'Sprint Review',
          date: '2026-12-15',
          notes: 'Demo ready',
        });
      }
    );

    it('returns 400 on missing required fields, bad date, or system-managed fields', async () => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
      });

      expect((await POST(postReq({ title: 'Missing date' }))).status).toBe(400);
      expect((await POST(postReq({ title: 'Bad', date: '2026-04-31' }))).status).toBe(400);
      expect(
        (await POST(postReq({ title: 'Ok', date: '2026-12-15', updated_at: 'now' }))).status
      ).toBe(400);
      expect(mocks.createEvent).not.toHaveBeenCalled();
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
