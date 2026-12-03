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
// Keep the real validation of the tasks service; only replace the database calls.
vi.mock('@/lib/planning/tasks-service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/planning/tasks-service')>()),
  listTasks: mocks.listTasks,
  createTask: mocks.createTask,
}));

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const URL = 'http://localhost/api/mcp';
const USER = 'user-1';
const TOKEN_ID = 'token-1';
const CLIENT = { marker: 'admin-client' };
const PERIOD_ID = '22222222-2222-4222-8222-222222222222';
const TASK = { id: '11111111-1111-4111-8111-111111111111', period_id: PERIOD_ID, title: 'Write slides' };

function bearer(scopes: string[] = ['*']) {
  mocks.resolveStudyAuth.mockResolvedValue({
    ok: true,
    method: 'bearer',
    userId: USER,
    tokenId: TOKEN_ID,
    scopes,
  });
}

function post(body: unknown, headers: Record<string, string> = { authorization: 'Bearer test-token' }) {
  return POST(
    new Request(URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  );
}

function rpc(method: string, params?: Record<string, unknown>, id: number | string = 1) {
  return { jsonrpc: '2.0', id, method, ...(params ? { params } : {}) };
}

async function callTool(name: string, args: Record<string, unknown>) {
  const res = await post(rpc('tools/call', { name, arguments: args }));
  expect(res.status).toBe(200);
  const json = await res.json();
  return { json, payload: JSON.parse(json.result.content[0].text) };
}

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createAdminClient.mockReturnValue(CLIENT);
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  errorSpy.mockRestore();
});

describe('/api/mcp methods other than POST', () => {
  it.each([
    ['GET', GET],
    ['PUT', PUT],
    ['PATCH', PATCH],
    ['DELETE', DELETE],
  ])('%s returns 405 with Allow: POST and no-store', async (_name, handler) => {
    const res = await handler();
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Method Not Allowed' });
  });
});

describe('POST /api/mcp authentication', () => {
  it('returns 401 without an Authorization header and never resolves the token', async () => {
    const res = await post(rpc('ping'), {});
    expect(res.status).toBe(401);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('returns 401 for an invalid token', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 401, error: 'Unauthorized' });
    const res = await post(rpc('ping'));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns 401 when authentication fell back to a session', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, method: 'session', userId: USER });
    const res = await post(rpc('ping'));
    expect(res.status).toBe(401);
  });

  it('resolves the token without required scopes', async () => {
    bearer(['tasks:read']);
    await post(rpc('ping'));
    expect(mocks.resolveStudyAuth).toHaveBeenCalledTimes(1);
    expect(mocks.resolveStudyAuth.mock.calls[0]).toHaveLength(1);
  });
});

describe('POST /api/mcp transport', () => {
  it('returns 413 for a body over 1 MB, after authentication', async () => {
    bearer();
    const big = JSON.stringify({ ...rpc('ping'), pad: 'x'.repeat(1024 * 1024) });
    const res = await post(big);
    expect(res.status).toBe(413);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Payload Too Large' });
  });

  it('returns 400 with -32700 for invalid JSON', async () => {
    bearer();
    const res = await post('{not json');
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const json = await res.json();
    expect(json.error.code).toBe(-32700);
    expect(json.id).toBeNull();
  });

  it('returns 400 with -32600 for a batch', async () => {
    bearer();
    const res = await post([rpc('ping')]);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32600);
  });

  it('returns 202 with an empty body and no-store for a notification', async () => {
    bearer();
    const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(res.status).toBe(202);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).toBe('');
  });

  it('answers -32601 for an unknown method', async () => {
    bearer();
    const res = await post(rpc('resources/list'));
    expect(res.status).toBe(200);
    expect((await res.json()).error.code).toBe(-32601);
  });
});

describe('POST /api/mcp session flow', () => {
  it('initialize negotiates the protocol version and returns server info', async () => {
    bearer();
    const res = await post(
      rpc('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const json = await res.json();
    expect(json).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'lifeos-mcp' },
      },
    });
  });

  it('ping returns an empty result', async () => {
    bearer();
    const res = await post(rpc('ping', undefined, 'p-1'));
    expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 'p-1', result: {} });
  });

  it('tools/list returns all 30 tools for a * token', async () => {
    bearer(['*']);
    const res = await post(rpc('tools/list'));
    const json = await res.json();
    expect(json.result.tools).toHaveLength(30);
  });

  it('tools/list returns only the tools the scopes allow', async () => {
    bearer(['tasks:read']);
    const res = await post(rpc('tools/list'));
    const names = (await res.json()).result.tools.map((t: { name: string }) => t.name);
    expect(names.sort()).toEqual(['get_task', 'list_tasks']);
  });

  it('tools/call runs a tool with the authenticated user', async () => {
    bearer(['tasks:read']);
    mocks.listTasks.mockResolvedValue({ ok: true, tasks: [TASK] });

    const { json, payload } = await callTool('list_tasks', { period_id: PERIOD_ID });

    expect(json.result.isError).toBeUndefined();
    expect(payload).toEqual({ tasks: [TASK] });
    expect(mocks.listTasks).toHaveBeenCalledWith(
      CLIENT,
      USER,
      expect.objectContaining({ period_id: PERIOD_ID })
    );
  });

  it('tools/call create returns the created record', async () => {
    bearer(['tasks:write']);
    mocks.createTask.mockResolvedValue({ ok: true, task: TASK });

    const { json, payload } = await callTool('create_task', { period_id: PERIOD_ID, title: 'Write slides' });

    expect(json.result.isError).toBeUndefined();
    expect(payload).toEqual({ task: TASK });
    expect(mocks.createTask).toHaveBeenCalledWith(CLIENT, USER, expect.any(Object));
  });

  it('tools/call without the scope is a Forbidden isError result and never touches the DB', async () => {
    bearer(['tasks:read']);
    const { json, payload } = await callTool('create_task', { period_id: PERIOD_ID, title: 'x' });

    expect(json.result.isError).toBe(true);
    expect(payload).toEqual({ error: 'Forbidden' });
    expect(mocks.createTask).not.toHaveBeenCalled();
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });

  it('tools/call with invalid arguments is a Bad Request isError result', async () => {
    bearer();
    const { json, payload } = await callTool('create_task', { period_id: PERIOD_ID, title: 'x', user_id: USER });

    expect(json.result.isError).toBe(true);
    expect(payload.error).toBe('Bad Request');
    expect(mocks.createTask).not.toHaveBeenCalled();
  });

  it('tools/call with an unknown tool answers -32602', async () => {
    bearer();
    const res = await post(rpc('tools/call', { name: 'drop_everything', arguments: {} }));
    expect(res.status).toBe(200);
    expect((await res.json()).error.code).toBe(-32602);
  });
});

describe('POST /api/mcp internal errors', () => {
  it('a failing service is a fixed 500 isError result without leaking details', async () => {
    bearer();
    mocks.listTasks.mockRejectedValue(new Error('relation "tasks" does not exist SECRET'));

    const { json, payload } = await callTool('list_tasks', {});

    expect(json.result.isError).toBe(true);
    expect(payload).toEqual({ error: 'Internal Server Error' });
    expect(JSON.stringify(json)).not.toContain('SECRET');
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('SECRET');
  });

  it('an authentication exception is a fixed 500 HTTP error', async () => {
    mocks.resolveStudyAuth.mockRejectedValue(new Error('db down SECRET'));

    const res = await post(rpc('ping'));

    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: 'Internal Server Error' });
    expect(text).not.toContain('SECRET');
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('SECRET');
  });

  it('a failing admin client is a fixed 500 isError result', async () => {
    bearer();
    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('missing key SECRET');
    });

    const { json, payload } = await callTool('list_tasks', {});

    expect(json.result.isError).toBe(true);
    expect(payload).toEqual({ error: 'Internal Server Error' });
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain('SECRET');
  });
});
