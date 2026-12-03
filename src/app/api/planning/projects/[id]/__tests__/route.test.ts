import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
  createAdminClient: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({ resolveStudyAuth: mocks.resolveStudyAuth }));
vi.mock('@/utils/supabase/admin', () => ({ createAdminClient: mocks.createAdminClient }));

import { DELETE, GET, PATCH, POST, PUT } from '../route';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const TOKEN_ID = '22222222-2222-2222-2222-222222222222';
const PERIOD_ID = '33333333-3333-3333-3333-333333333333';
const GOAL_ID = '44444444-4444-4444-4444-444444444444';
const PROJECT_ID = '55555555-5555-5555-5555-555555555555';
const ARCHIVE_ID = '66666666-6666-6666-6666-666666666666';

const BEARER_HEADERS = {
  authorization: 'Bearer lifeos_test_secret_token',
  'content-type': 'application/json',
};

function paramsOf(id: string) {
  return { params: Promise.resolve({ id }) };
}

function makeProjectRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PROJECT_ID,
    period_id: PERIOD_ID,
    goal_id: GOAL_ID,
    title: 'Project Alpha',
    deadline: '2026-12-20',
    priority: 'P1',
    notes: 'Notes',
    status: 'todo',
    ...overrides,
  };
}

function fakeSupabase(opts: {
  getResult?: { data: unknown; error: unknown };
  updateResult?: { data: unknown; error: unknown };
  rpcResult?: { data: unknown; error: unknown };
  ownedPeriods?: Set<string>;
  ownedGoals?: Set<string>;
} = {}) {
  const ownedPeriods = opts.ownedPeriods ?? new Set([PERIOD_ID]);
  const ownedGoals = opts.ownedGoals ?? new Set([GOAL_ID]);
  const rpcCalls: Array<{ fn: string; args: unknown }> = [];
  let lastPatch: Record<string, unknown> | null = null;

  const client = {
    from: (table: string) => {
      if (table === 'periods' || table === 'goals') {
        let checkedId = '';
        let checkedUser = '';
        const refBuilder = {
          select: () => refBuilder,
          eq: (col: string, val: unknown) => {
            if (col === 'id') checkedId = String(val);
            if (col === 'user_id') checkedUser = String(val);
            return refBuilder;
          },
          maybeSingle: async () => {
            const set = table === 'periods' ? ownedPeriods : ownedGoals;
            const ok = checkedUser === USER_ID && set.has(checkedId);
            return { data: ok ? { id: checkedId } : null, error: null };
          },
        };
        return refBuilder;
      }

      const queryBuilder = {
        select: () => queryBuilder,
        eq: () => queryBuilder,
        maybeSingle: async () => opts.getResult ?? { data: makeProjectRow(), error: null },
      };

      const updateBuilder = {
        eq: () => updateBuilder,
        select: () => updateBuilder,
        maybeSingle: async () =>
          opts.updateResult ?? {
            data: makeProjectRow(lastPatch ?? {}),
            error: null,
          },
      };

      return {
        select: () => queryBuilder,
        update: (patch: Record<string, unknown>) => {
          lastPatch = patch;
          return updateBuilder;
        },
      };
    },
    rpc: async (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args });
      return (
        opts.rpcResult ?? {
          data: { status: 'deleted', id: PROJECT_ID, archive_id: ARCHIVE_ID },
          error: null,
        }
      );
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    rpcCalls,
    getLastPatch: () => lastPatch,
  };
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.resolveStudyAuth.mockReset();
  mocks.createAdminClient.mockReset();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('/api/planning/projects/[id] auth & non-UUID checks', () => {
  it('returns 401 without Authorization header', async () => {
    const res = await GET(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`),
      paramsOf(PROJECT_ID)
    );

    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('returns 403 when scope is insufficient for GET, PATCH, or DELETE', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Insufficient token scope',
    });

    const getRes = await GET(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        headers: BEARER_HEADERS,
      }),
      paramsOf(PROJECT_ID)
    );
    expect(getRes.status).toBe(403);
    expect(mocks.resolveStudyAuth).toHaveBeenLastCalledWith(expect.any(Request), {
      requiredScopes: ['projects:read', 'planning:read'],
    });

    const patchRes = await PATCH(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'PATCH',
        headers: BEARER_HEADERS,
        body: JSON.stringify({ title: 'Updated' }),
      }),
      paramsOf(PROJECT_ID)
    );
    expect(patchRes.status).toBe(403);
    expect(mocks.resolveStudyAuth).toHaveBeenLastCalledWith(expect.any(Request), {
      requiredScopes: ['projects:write', 'planning:write'],
    });

    const delRes = await DELETE(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'DELETE',
        headers: BEARER_HEADERS,
      }),
      paramsOf(PROJECT_ID)
    );
    expect(delRes.status).toBe(403);
    expect(mocks.resolveStudyAuth).toHaveBeenLastCalledWith(expect.any(Request), {
      requiredScopes: ['projects:delete', 'planning:delete'],
    });
  });

  it('returns 404 without calling DB when id is not a valid UUID', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['planning:read'],
    });

    const getRes = await GET(
      new Request('http://localhost/api/planning/projects/not-a-uuid', {
        headers: BEARER_HEADERS,
      }),
      paramsOf('not-a-uuid')
    );
    const patchRes = await PATCH(
      new Request('http://localhost/api/planning/projects/not-a-uuid', {
        method: 'PATCH',
        headers: BEARER_HEADERS,
        body: '{invalid',
      }),
      paramsOf('not-a-uuid')
    );
    const delRes = await DELETE(
      new Request('http://localhost/api/planning/projects/not-a-uuid', {
        method: 'DELETE',
        headers: BEARER_HEADERS,
      }),
      paramsOf('not-a-uuid')
    );

    expect(getRes.status).toBe(404);
    expect(patchRes.status).toBe(404);
    expect(delRes.status).toBe(404);
    expect(getRes.headers.get('Cache-Control')).toBe('no-store');
    expect(patchRes.headers.get('Cache-Control')).toBe('no-store');
    expect(delRes.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.createAdminClient).not.toHaveBeenCalled();
  });
});

describe('GET /api/planning/projects/[id]', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['projects:read'],
    });
  });

  it('returns 200 { project } without user_id', async () => {
    const db = fakeSupabase({ getResult: { data: makeProjectRow({ user_id: USER_ID }), error: null } });
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await GET(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        headers: BEARER_HEADERS,
      }),
      paramsOf(PROJECT_ID)
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const json = await res.json();
    expect(json).toEqual({ project: makeProjectRow() });
    expect(json.project).not.toHaveProperty('user_id');
  });

  it('returns 404 when missing or owned by another user', async () => {
    const db = fakeSupabase({ getResult: { data: null, error: null } });
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await GET(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        headers: BEARER_HEADERS,
      }),
      paramsOf(PROJECT_ID)
    );

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Not Found' });
  });
});

describe('PATCH /api/planning/projects/[id]', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['projects:write'],
    });
  });

  it('updates provided fields including status=pending and nullable clears', async () => {
    const db = fakeSupabase();
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await PATCH(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'PATCH',
        headers: BEARER_HEADERS,
        body: JSON.stringify({
          title: '  Renamed  ',
          goal_id: null,
          deadline: null,
          priority: null,
          notes: null,
          status: 'pending',
        }),
      }),
      paramsOf(PROJECT_ID)
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(db.getLastPatch()).toEqual({
      title: 'Renamed',
      goal_id: null,
      deadline: null,
      priority: null,
      notes: null,
      status: 'pending',
    });
    expect(await res.json()).toEqual({
      project: makeProjectRow({
        title: 'Renamed',
        goal_id: null,
        deadline: null,
        priority: null,
        notes: null,
        status: 'pending',
      }),
    });
  });

  it('returns 400 for empty {}, unknown fields, null required fields, and unowned refs', async () => {
    const emptyRes = await PATCH(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'PATCH',
        headers: BEARER_HEADERS,
        body: JSON.stringify({}),
      }),
      paramsOf(PROJECT_ID)
    );
    expect(emptyRes.status).toBe(400);

    const nullReqRes = await PATCH(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'PATCH',
        headers: BEARER_HEADERS,
        body: JSON.stringify({ period_id: null, title: null, status: null }),
      }),
      paramsOf(PROJECT_ID)
    );
    expect(nullReqRes.status).toBe(400);

    const db = fakeSupabase({ ownedPeriods: new Set(), ownedGoals: new Set() });
    mocks.createAdminClient.mockReturnValue(db.client);
    const badRefRes = await PATCH(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'PATCH',
        headers: BEARER_HEADERS,
        body: JSON.stringify({ period_id: PERIOD_ID, goal_id: GOAL_ID }),
      }),
      paramsOf(PROJECT_ID)
    );
    expect(badRefRes.status).toBe(400);
  });

  it('returns 404 when project does not exist or belongs to another user', async () => {
    const db = fakeSupabase({ updateResult: { data: null, error: null } });
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await PATCH(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'PATCH',
        headers: BEARER_HEADERS,
        body: JSON.stringify({ title: 'Updated' }),
      }),
      paramsOf(PROJECT_ID)
    );

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Not Found' });
  });
});

describe('DELETE /api/planning/projects/[id]', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: TOKEN_ID,
      scopes: ['planning:delete'],
    });
  });

  it('calls delete_planning_record RPC and returns 200 { deleted: { id, archive_id } }', async () => {
    const db = fakeSupabase();
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await DELETE(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'DELETE',
        headers: BEARER_HEADERS,
      }),
      paramsOf(PROJECT_ID)
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      deleted: { id: PROJECT_ID, archive_id: ARCHIVE_ID },
    });
    expect(db.rpcCalls).toEqual([
      {
        fn: 'delete_planning_record',
        args: {
          p_table_name: 'projects',
          p_record_id: PROJECT_ID,
          p_user_id: USER_ID,
          p_token_id: TOKEN_ID,
        },
      },
    ]);
  });

  it('returns 404 when RPC returns not_found', async () => {
    const db = fakeSupabase({ rpcResult: { data: { status: 'not_found' }, error: null } });
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await DELETE(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'DELETE',
        headers: BEARER_HEADERS,
      }),
      paramsOf(PROJECT_ID)
    );

    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Not Found' });
  });

  it('returns 500 without leaking RPC/DB error details', async () => {
    const db = fakeSupabase({
      rpcResult: { data: null, error: { message: 'permission denied for function delete_planning_record' } },
    });
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await DELETE(
      new Request(`http://localhost/api/planning/projects/${PROJECT_ID}`, {
        method: 'DELETE',
        headers: BEARER_HEADERS,
      }),
      paramsOf(PROJECT_ID)
    );

    const text = await res.text();
    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(text).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/permission denied/);
  });
});

describe('disallowed methods on /api/planning/projects/[id]', () => {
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
