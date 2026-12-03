import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
  listOpenTasks: vi.fn(),
}));

vi.mock('@/lib/study/auth', () => ({ resolveStudyAuth: mocks.resolveStudyAuth }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock('@/lib/muse/tasks-service', () => ({ listOpenTasks: mocks.listOpenTasks }));

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const ADMIN_CLIENT = { marker: 'admin-client' };

const TASK = {
  id: 'task-1',
  title: 'Write slides',
  status: 'todo',
  deadline: '2026-12-05',
  priority: 'P0',
  estimated_minutes: null,
  project: null,
  goal: null,
  period: { id: 'period-1', name: '2026 Winter', start_date: '2026-11-25', end_date: '2026-12-31' },
};

function getRequest(headers?: Record<string, string>): Request {
  return new Request('http://localhost/api/muse/tasks', { method: 'GET', headers });
}

const bearer = { authorization: 'Bearer lifeos_test_token' };

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.resolveStudyAuth.mockReset();
  mocks.createAdminClient.mockReset().mockReturnValue(ADMIN_CLIENT);
  mocks.listOpenTasks.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('GET /api/muse/tasks authentication', () => {
  it('returns 401 without an Authorization header and never checks cookies', async () => {
    const res = await GET(getRequest());

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
    expect(mocks.listOpenTasks).not.toHaveBeenCalled();
  });

  it('requires tasks:read or planning:read scope', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: false, status: 401, error: 'x' });

    await GET(getRequest(bearer));

    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['tasks:read', 'planning:read'],
    });
  });

  it('returns a fixed 401 body for an invalid or revoked token (no reason)', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 401,
      error: 'Invalid or revoked API token',
    });

    const res = await GET(getRequest({ authorization: 'Bearer wrong' }));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.listOpenTasks).not.toHaveBeenCalled();
  });

  it('returns a fixed 401 body for a malformed Authorization header', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 401,
      error: 'Invalid Authorization header format',
    });

    const res = await GET(getRequest({ authorization: 'Basic abc' }));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('returns a fixed 403 body for a token without tasks:read or planning:read (e.g. study:write)', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Insufficient token scope',
    });

    const res = await GET(getRequest(bearer));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Forbidden' });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.listOpenTasks).not.toHaveBeenCalled();
  });

  it('rejects a non-bearer success defensively', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: 'user-1', method: 'session' });

    const res = await GET(getRequest(bearer));

    expect(res.status).toBe(401);
    expect(mocks.listOpenTasks).not.toHaveBeenCalled();
  });
});

describe('GET /api/muse/tasks success', () => {
  it('returns 200 with the tasks of the token owner', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
      tokenId: 'token-1',
      scopes: ['tasks:read'],
    });
    mocks.listOpenTasks.mockResolvedValue({ ok: true, tasks: [TASK] });

    const res = await GET(getRequest(bearer));

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ tasks: [TASK] });
    expect(mocks.listOpenTasks).toHaveBeenCalledWith(ADMIN_CLIENT, 'user-1');
  });

  it('returns 200 when authorized with planning:read', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
      tokenId: 'token-2',
      scopes: ['planning:read'],
    });
    mocks.listOpenTasks.mockResolvedValue({ ok: true, tasks: [TASK] });

    const res = await GET(getRequest(bearer));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ tasks: [TASK] });
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['tasks:read', 'planning:read'],
    });
  });

  it('returns an empty list as { tasks: [] }', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: 'user-1', method: 'bearer' });
    mocks.listOpenTasks.mockResolvedValue({ ok: true, tasks: [] });

    const res = await GET(getRequest(bearer));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ tasks: [] });
  });
});

describe('GET /api/muse/tasks errors', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: 'user-1', method: 'bearer' });
  });

  it('returns a fixed 500 body when the service fails', async () => {
    mocks.listOpenTasks.mockResolvedValue({ ok: false });

    const res = await GET(getRequest(bearer));

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Internal Server Error' });
  });

  it('does not leak configuration details when the admin client throws', async () => {
    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('Missing environment variable: SUPABASE_SERVICE_ROLE_KEY');
    });

    const res = await GET(getRequest(bearer));
    const body = await res.text();

    expect(res.status).toBe(500);
    expect(body).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(body).not.toMatch(/SUPABASE|environment|Missing/);
    const logged = JSON.stringify(consoleError.mock.calls);
    expect(logged).not.toMatch(/SUPABASE|environment|Missing|lifeos_test_token/);
  });

  it('does not leak details when token verification throws', async () => {
    mocks.resolveStudyAuth.mockRejectedValue(new Error('select * from api_tokens failed'));

    const res = await GET(getRequest(bearer));
    const body = await res.text();

    expect(res.status).toBe(500);
    expect(body).not.toMatch(/api_tokens|select/);
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/api_tokens|select|lifeos_test_token/);
  });
});

describe('other methods', () => {
  it.each([
    ['POST', POST],
    ['PUT', PUT],
    ['PATCH', PATCH],
    ['DELETE', DELETE],
  ])('%s returns 405 with Allow: GET and no-store', async (_name, handler) => {
    const res = await handler();

    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('GET');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Method Not Allowed' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
    expect(mocks.listOpenTasks).not.toHaveBeenCalled();
  });
});
