import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  getTaskById: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({ resolveStudyAuth: mocks.resolveStudyAuth }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock('@/lib/planning/tasks-service', async () => {
  const actual = await vi.importActual<typeof import('@/lib/planning/tasks-service')>(
    '@/lib/planning/tasks-service'
  );
  return {
    ...actual,
    getTaskById: mocks.getTaskById,
    updateTask: mocks.updateTask,
    deleteTask: mocks.deleteTask,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const TOKEN_ID = '22222222-2222-2222-2222-222222222222';
const PERIOD_ID = '33333333-3333-3333-3333-333333333333';
const TASK_ID = '66666666-6666-6666-6666-666666666666';
const ARCHIVE_ID = '77777777-7777-7777-7777-777777777777';

const TASK = {
  id: TASK_ID,
  period_id: PERIOD_ID,
  project_id: null,
  goal_id: null,
  title: 'Write tests',
  deadline: '2026-12-10',
  priority: 'P1' as const,
  notes: 'Some notes',
  status: 'todo' as const,
};

const bearer = { authorization: 'Bearer lifeos_test_token' };

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function makeReq(method: string, id: string, body?: string, headers: Record<string, string> = bearer) {
  return new Request(`http://localhost/api/planning/tasks/${id}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json', ...headers } : headers,
    body,
  });
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.resolveStudyAuth.mockReset();
  mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
  mocks.getTaskById.mockReset();
  mocks.updateTask.mockReset();
  mocks.deleteTask.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('/api/planning/tasks/[id] auth & scope', () => {
  it('returns 401 without Authorization header for GET, PATCH, DELETE', async () => {
    for (const [method, handler] of [
      ['GET', GET],
      ['PATCH', PATCH],
      ['DELETE', DELETE],
    ] as const) {
      const res = await handler(makeReq(method, TASK_ID, method === 'PATCH' ? '{}' : undefined, {}), ctx(TASK_ID));
      expect(res.status).toBe(401);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ error: 'Unauthorized' });
    }
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('returns 403 when scope is insufficient for GET, PATCH, DELETE', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'Insufficient scope' });

    const getRes = await GET(makeReq('GET', TASK_ID), ctx(TASK_ID));
    expect(getRes.status).toBe(403);
    expect(mocks.resolveStudyAuth).toHaveBeenLastCalledWith(expect.any(Request), {
      requiredScopes: ['tasks:read', 'planning:read'],
    });

    const patchRes = await PATCH(makeReq('PATCH', TASK_ID, '{"title":"A"}'), ctx(TASK_ID));
    expect(patchRes.status).toBe(403);
    expect(mocks.resolveStudyAuth).toHaveBeenLastCalledWith(expect.any(Request), {
      requiredScopes: ['tasks:write', 'planning:write'],
    });

    const delRes = await DELETE(makeReq('DELETE', TASK_ID), ctx(TASK_ID));
    expect(delRes.status).toBe(403);
    expect(mocks.resolveStudyAuth).toHaveBeenLastCalledWith(expect.any(Request), {
      requiredScopes: ['tasks:delete', 'planning:delete'],
    });
  });
});

describe('non-UUID :id handling', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['planning:read', 'planning:write', 'planning:delete'],
    });
  });

  it('returns 404 without calling DB for non-UUID id on GET, PATCH, DELETE', async () => {
    const getRes = await GET(makeReq('GET', 'not-a-uuid'), ctx('not-a-uuid'));
    expect(getRes.status).toBe(404);
    expect(getRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await getRes.json()).toEqual({ error: 'Not Found' });

    const patchRes = await PATCH(makeReq('PATCH', 'not-a-uuid', '{}'), ctx('not-a-uuid'));
    expect(patchRes.status).toBe(404);
    expect(patchRes.headers.get('Cache-Control')).toBe('no-store');

    const delRes = await DELETE(makeReq('DELETE', 'not-a-uuid'), ctx('not-a-uuid'));
    expect(delRes.status).toBe(404);
    expect(delRes.headers.get('Cache-Control')).toBe('no-store');

    expect(mocks.createAdminClient).not.toHaveBeenCalled();
    expect(mocks.getTaskById).not.toHaveBeenCalled();
    expect(mocks.updateTask).not.toHaveBeenCalled();
    expect(mocks.deleteTask).not.toHaveBeenCalled();
  });
});

describe('GET /api/planning/tasks/[id]', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['tasks:read'],
    });
  });

  it('returns 200 { task } when found', async () => {
    mocks.getTaskById.mockResolvedValue({ ok: true, task: TASK });

    const res = await GET(makeReq('GET', TASK_ID), ctx(TASK_ID));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ task: TASK });
    expect(mocks.getTaskById).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, TASK_ID);
  });

  it('returns 404 when missing or owned by another user', async () => {
    mocks.getTaskById.mockResolvedValue({ ok: false, kind: 'not_found' });

    const res = await GET(makeReq('GET', TASK_ID), ctx(TASK_ID));
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Not Found' });
  });
});

describe('PATCH /api/planning/tasks/[id]', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['planning:write'],
    });
  });

  it('returns 200 { task } on valid partial update', async () => {
    mocks.updateTask.mockResolvedValue({ ok: true, task: { ...TASK, status: 'pending' } });

    const res = await PATCH(
      makeReq('PATCH', TASK_ID, JSON.stringify({ status: 'pending', deadline: null })),
      ctx(TASK_ID)
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ task: { ...TASK, status: 'pending' } });
    expect(mocks.updateTask).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, TASK_ID, {
      status: 'pending',
      deadline: null,
    });
  });

  it('returns 400 for empty {}, unknown fields, null required fields, and invalid refs', async () => {
    expect((await PATCH(makeReq('PATCH', TASK_ID, '{}'), ctx(TASK_ID))).status).toBe(400);
    expect(
      (await PATCH(makeReq('PATCH', TASK_ID, JSON.stringify({ id: TASK_ID })), ctx(TASK_ID))).status
    ).toBe(400);
    expect(
      (await PATCH(makeReq('PATCH', TASK_ID, JSON.stringify({ period_id: null })), ctx(TASK_ID))).status
    ).toBe(400);
    expect(mocks.updateTask).not.toHaveBeenCalled();

    mocks.updateTask.mockResolvedValue({
      ok: false,
      kind: 'bad_request',
      details: [{ field: 'goal_id', message: 'Referenced goal_id does not exist' }],
    });
    const badRef = await PATCH(
      makeReq('PATCH', TASK_ID, JSON.stringify({ goal_id: PERIOD_ID })),
      ctx(TASK_ID)
    );
    expect(badRef.status).toBe(400);
    expect(badRef.headers.get('Cache-Control')).toBe('no-store');
  });

  it('returns 404 when target task does not exist', async () => {
    mocks.updateTask.mockResolvedValue({ ok: false, kind: 'not_found' });

    const res = await PATCH(makeReq('PATCH', TASK_ID, JSON.stringify({ title: 'X' })), ctx(TASK_ID));
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('DELETE /api/planning/tasks/[id]', () => {
  it('returns 200 { deleted: { id, archive_id } } and passes tokenId to deleteTask', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['tasks:delete'],
    });
    mocks.deleteTask.mockResolvedValue({
      ok: true,
      deleted: { id: TASK_ID, archive_id: ARCHIVE_ID },
    });

    const res = await DELETE(makeReq('DELETE', TASK_ID), ctx(TASK_ID));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ deleted: { id: TASK_ID, archive_id: ARCHIVE_ID } });
    expect(mocks.deleteTask).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, TASK_ID, TOKEN_ID);
  });

  it('returns 404 when task is not found and 500 without leaking on internal error', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['planning:delete'],
    });

    mocks.deleteTask.mockResolvedValue({ ok: false, kind: 'not_found' });
    const notFound = await DELETE(makeReq('DELETE', TASK_ID), ctx(TASK_ID));
    expect(notFound.status).toBe(404);

    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY missing');
    });
    const errRes = await DELETE(makeReq('DELETE', TASK_ID), ctx(TASK_ID));
    const text = await errRes.text();
    expect(errRes.status).toBe(500);
    expect(errRes.headers.get('Cache-Control')).toBe('no-store');
    expect(text).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  });
});

describe('other methods on /api/planning/tasks/[id]', () => {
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
