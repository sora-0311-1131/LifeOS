import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  listTasks: vi.fn(),
  createTask: vi.fn(),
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
    listTasks: mocks.listTasks,
    createTask: mocks.createTask,
  };
});

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PERIOD_ID = '33333333-3333-3333-3333-333333333333';
const TASK_ID = '66666666-6666-6666-6666-666666666666';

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

function getReq(query = '', headers?: Record<string, string>): Request {
  return new Request(`http://localhost/api/planning/tasks${query}`, { method: 'GET', headers });
}

function postReq(body: string, headers: Record<string, string> = bearer): Request {
  return new Request('http://localhost/api/planning/tasks', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
  });
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.resolveStudyAuth.mockReset();
  mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
  mocks.listTasks.mockReset();
  mocks.createTask.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('/api/planning/tasks auth', () => {
  it('GET returns 401 without Authorization header and never checks cookies', async () => {
    const res = await GET(getReq());

    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('POST returns 401 without Authorization header', async () => {
    const res = await POST(postReq('{}', {}));

    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('returns 403 Forbidden when scope is insufficient', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 403, error: 'Insufficient scope' });

    const getRes = await GET(getReq('', bearer));
    expect(getRes.status).toBe(403);
    expect(getRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await getRes.json()).toEqual({ error: 'Forbidden' });
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['tasks:read', 'planning:read'],
    });

    const postRes = await POST(postReq('{}'));
    expect(postRes.status).toBe(403);
    expect(postRes.headers.get('Cache-Control')).toBe('no-store');
    expect(await postRes.json()).toEqual({ error: 'Forbidden' });
    expect(mocks.resolveStudyAuth).toHaveBeenLastCalledWith(expect.any(Request), {
      requiredScopes: ['tasks:write', 'planning:write'],
    });
  });
});

describe('GET /api/planning/tasks', () => {
  it.each([['tasks:read'], ['planning:read']])(
    'returns 200 { tasks } when authorized via %s',
    async (scope) => {
      mocks.resolveStudyAuth.mockResolvedValue({
        ok: true,
        userId: USER_ID,
        method: 'bearer',
        tokenId: 'tok-1',
        scopes: [scope],
      });
      mocks.listTasks.mockResolvedValue({ ok: true, tasks: [TASK] });

      const res = await GET(getReq(`?period_id=${PERIOD_ID}&status=todo,pending`, bearer));

      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(await res.json()).toEqual({ tasks: [TASK] });
      expect(mocks.listTasks).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, {
        period_id: PERIOD_ID,
        statuses: ['todo', 'pending'],
      });
    }
  );

  it('returns 400 Bad Request for unknown or invalid query params without touching DB', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['tasks:read'],
    });

    const res = await GET(getReq('?unknown=1&status=bogus', bearer));

    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(body.error).toBe('Bad Request');
    expect(Array.isArray(body.details)).toBe(true);
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
    expect(mocks.listTasks).not.toHaveBeenCalled();
  });

  it('returns fixed 500 without leaking secrets when createAdminClient throws', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      scopes: ['tasks:read'],
    });
    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY');
    });

    const res = await GET(getReq('', bearer));
    const text = await res.text();

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(text).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY/);
  });
});

describe('POST /api/planning/tasks', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: 'tok-1',
      scopes: ['tasks:write'],
    });
  });

  it('returns 201 { task } with default status todo and null optionals', async () => {
    mocks.createTask.mockResolvedValue({ ok: true, task: TASK });

    const res = await POST(postReq(JSON.stringify({ period_id: PERIOD_ID, title: '  Write tests ' })));

    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ task: TASK });
    expect(mocks.createTask).toHaveBeenCalledWith(ADMIN_CLIENT, USER_ID, {
      period_id: PERIOD_ID,
      project_id: null,
      goal_id: null,
      title: 'Write tests',
      deadline: null,
      priority: null,
      notes: null,
      status: 'todo',
    });
  });

  it('returns 400 on invalid JSON, unknown fields, or unowned reference', async () => {
    const badJson = await POST(postReq('{invalid'));
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get('Cache-Control')).toBe('no-store');

    const unknownField = await POST(
      postReq(JSON.stringify({ period_id: PERIOD_ID, title: 'A', user_id: USER_ID }))
    );
    expect(unknownField.status).toBe(400);
    expect(mocks.createTask).not.toHaveBeenCalled();

    mocks.createTask.mockResolvedValue({
      ok: false,
      kind: 'bad_request',
      details: [{ field: 'period_id', message: 'Referenced period_id does not exist' }],
    });
    const badRef = await POST(postReq(JSON.stringify({ period_id: PERIOD_ID, title: 'A' })));
    expect(badRef.status).toBe(400);
    expect(badRef.headers.get('Cache-Control')).toBe('no-store');
    expect(await badRef.json()).toEqual({
      error: 'Bad Request',
      details: [{ field: 'period_id', message: 'Referenced period_id does not exist' }],
    });
  });

  it('returns 500 when createTask fails internally', async () => {
    mocks.createTask.mockResolvedValue({ ok: false, kind: 'internal' });

    const res = await POST(postReq(JSON.stringify({ period_id: PERIOD_ID, title: 'A' })));
    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Internal Server Error' });
  });
});

describe('other methods on /api/planning/tasks', () => {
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
