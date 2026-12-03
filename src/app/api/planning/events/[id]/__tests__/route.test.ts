import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  getEventById: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({ resolveStudyAuth: mocks.resolveStudyAuth }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock('@/lib/planning/events-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/planning/events-service')>();
  return {
    ...actual,
    getEventById: mocks.getEventById,
    updateEvent: mocks.updateEvent,
    deleteEvent: mocks.deleteEvent,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const TOKEN_ID = '22222222-2222-2222-2222-222222222222';
const EVENT_ID = '66666666-6666-6666-6666-666666666666';

const EVENT = {
  id: EVENT_ID,
  title: 'Sprint Review',
  date: '2026-12-15',
  notes: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-03T12:00:00Z',
};

const bearer = { authorization: 'Bearer lifeos_test_token' };

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function req(method: string, body?: unknown, headers: Record<string, string> = bearer) {
  return new Request(`http://localhost/api/planning/events/${EVENT_ID}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json', ...headers } : headers,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

describe('/api/planning/events/[id] route', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.resolveStudyAuth.mockReset();
    mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
    mocks.getEventById.mockReset();
    mocks.updateEvent.mockReset();
    mocks.deleteEvent.mockReset();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('returns 401 when Authorization header is missing and 403 on insufficient scope', async () => {
    const unauth = await GET(req('GET', undefined, {}), ctx(EVENT_ID));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();

    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'nope' });
    const forbidden = await PATCH(req('PATCH', { title: 'x' }), ctx(EVENT_ID));
    expect(forbidden.status).toBe(403);
    expect(forbidden.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['events:write', 'planning:write'],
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
      const res = await fn(req(method, body), ctx('bad-id'));
      expect(res.status).toBe(404);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ error: 'Not Found' });
    }
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it('GET returns 200 { event } or 404 when not found / other user', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['events:read'],
    });
    mocks.getEventById.mockResolvedValueOnce({ ok: true, status: 'found', event: EVENT });

    const okRes = await GET(req('GET'), ctx(EVENT_ID));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await okRes.json()).toEqual({ event: EVENT });

    mocks.getEventById.mockResolvedValueOnce({ ok: true, status: 'not_found' });
    expect((await GET(req('GET'), ctx(EVENT_ID))).status).toBe(404);
  });

  it('PATCH updates fields, rejects empty/{} or null date/title, allows null notes, and returns 200/404', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['planning:write'],
    });

    expect((await PATCH(req('PATCH', {}), ctx(EVENT_ID))).status).toBe(400);
    expect((await PATCH(req('PATCH', { date: null }), ctx(EVENT_ID))).status).toBe(400);
    expect((await PATCH(req('PATCH', { title: null }), ctx(EVENT_ID))).status).toBe(400);
    expect((await PATCH(req('PATCH', { updated_at: 'x' }), ctx(EVENT_ID))).status).toBe(400);
    expect(mocks.updateEvent).not.toHaveBeenCalled();

    mocks.updateEvent.mockResolvedValueOnce({
      ok: true,
      status: 'updated',
      event: { ...EVENT, notes: null },
    });
    const okRes = await PATCH(req('PATCH', { notes: null }), ctx(EVENT_ID));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await okRes.json()).toEqual({ event: { ...EVENT, notes: null } });
    expect(mocks.updateEvent).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, EVENT_ID, {
      notes: null,
    });

    mocks.updateEvent.mockResolvedValueOnce({ ok: true, status: 'not_found' });
    expect((await PATCH(req('PATCH', { title: 'Missing' }), ctx(EVENT_ID))).status).toBe(404);
  });

  it('DELETE returns 200 { deleted } with archive_id or 404 or 500', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['events:delete'],
    });

    mocks.deleteEvent.mockResolvedValueOnce({
      ok: true,
      status: 'deleted',
      deleted: { id: EVENT_ID, archive_id: 'arch-2' },
    });
    const okRes = await DELETE(req('DELETE'), ctx(EVENT_ID));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await okRes.json()).toEqual({ deleted: { id: EVENT_ID, archive_id: 'arch-2' } });
    expect(mocks.deleteEvent).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, EVENT_ID, TOKEN_ID);

    mocks.deleteEvent.mockResolvedValueOnce({ ok: true, status: 'not_found' });
    expect((await DELETE(req('DELETE'), ctx(EVENT_ID))).status).toBe(404);

    mocks.deleteEvent.mockResolvedValueOnce({ ok: false, internalError: true });
    const errRes = await DELETE(req('DELETE'), ctx(EVENT_ID));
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
