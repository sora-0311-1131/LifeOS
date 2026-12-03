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
const PERIOD_ID = '33333333-3333-3333-3333-333333333333';
const GOAL_ID = '44444444-4444-4444-4444-444444444444';
const PROJECT_ID = '55555555-5555-5555-5555-555555555555';

const BEARER_HEADERS = {
  authorization: 'Bearer lifeos_test_secret_token',
  'content-type': 'application/json',
};

function makeProjectRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PROJECT_ID,
    period_id: PERIOD_ID,
    goal_id: null,
    title: 'Planning API Project',
    deadline: '2026-12-20',
    priority: 'P1',
    notes: 'Some notes',
    status: 'todo',
    ...overrides,
  };
}

function fakeSupabase(opts: {
  listResult?: { data: unknown; error: unknown };
  ownedPeriods?: Set<string>;
  ownedGoals?: Set<string>;
  insertResult?: { data: unknown; error: unknown };
} = {}) {
  const ownedPeriods = opts.ownedPeriods ?? new Set([PERIOD_ID]);
  const ownedGoals = opts.ownedGoals ?? new Set([GOAL_ID]);
  const eqCalls: Array<{ table: string; col: string; val: unknown }> = [];
  const inCalls: Array<{ table: string; col: string; vals: unknown[] }> = [];
  let lastInserted: Record<string, unknown> | null = null;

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

      const listBuilder = {
        select: () => listBuilder,
        eq: (col: string, val: unknown) => {
          eqCalls.push({ table, col, val });
          return listBuilder;
        },
        in: (col: string, vals: unknown[]) => {
          inCalls.push({ table, col, vals });
          return listBuilder;
        },
        then: (resolve: (value: { data: unknown; error: unknown }) => void) =>
          resolve(opts.listResult ?? { data: [makeProjectRow()], error: null }),
      };

      return {
        select: listBuilder.select,
        insert: (payload: Record<string, unknown>) => {
          lastInserted = payload;
          return {
            select: () => ({
              single: async () =>
                opts.insertResult ?? {
                  data: {
                    id: PROJECT_ID,
                    period_id: payload.period_id,
                    goal_id: payload.goal_id,
                    title: payload.title,
                    deadline: payload.deadline,
                    priority: payload.priority,
                    notes: payload.notes,
                    status: payload.status,
                  },
                  error: null,
                },
            }),
          };
        },
      };
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    eqCalls,
    inCalls,
    getLastInserted: () => lastInserted,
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

describe('/api/planning/projects auth & scopes', () => {
  it('returns 401 with no-store when Authorization header is missing', async () => {
    const res = await GET(new Request('http://localhost/api/planning/projects'));

    expect(res.status).toBe(401);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('returns 403 with no-store when token lacks projects or planning scope', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Insufficient token scope',
    });

    const res = await POST(
      new Request('http://localhost/api/planning/projects', {
        method: 'POST',
        headers: BEARER_HEADERS,
        body: JSON.stringify({ period_id: PERIOD_ID, title: 'A' }),
      })
    );

    expect(res.status).toBe(403);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Forbidden' });
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['projects:write', 'planning:write'],
    });
  });

  it.each([
    ['projects:read'],
    ['planning:read'],
  ])('GET succeeds with %s scope', async (scope) => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: 'tok-1',
      scopes: [scope],
    });
    const db = fakeSupabase();
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await GET(
      new Request('http://localhost/api/planning/projects', { headers: BEARER_HEADERS })
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request), {
      requiredScopes: ['projects:read', 'planning:read'],
    });
  });
});

describe('GET /api/planning/projects', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: 'tok-1',
      scopes: ['projects:read'],
    });
  });

  it('returns 200 { projects } sorted and filtered by period_id, goal_id, status', async () => {
    const db = fakeSupabase({
      listResult: {
        data: [
          makeProjectRow({ id: 'p-2', deadline: null, priority: 'P0', user_id: USER_ID }),
          makeProjectRow({ id: 'p-1', deadline: '2026-12-05', priority: 'P1' }),
        ],
        error: null,
      },
    });
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await GET(
      new Request(
        `http://localhost/api/planning/projects?period_id=${PERIOD_ID}&goal_id=${GOAL_ID}&status=todo,pending`,
        { headers: BEARER_HEADERS }
      )
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const json = await res.json();
    expect(json.projects.map((p: { id: string }) => p.id)).toEqual(['p-1', 'p-2']);
    expect(json.projects[1]).not.toHaveProperty('user_id');
    expect(db.eqCalls).toEqual([
      { table: 'projects', col: 'user_id', val: USER_ID },
      { table: 'projects', col: 'period_id', val: PERIOD_ID },
      { table: 'projects', col: 'goal_id', val: GOAL_ID },
    ]);
    expect(db.inCalls).toEqual([
      { table: 'projects', col: 'status', vals: ['todo', 'pending'] },
    ]);
  });

  it('returns 400 on unknown or invalid query params', async () => {
    const res = await GET(
      new Request('http://localhost/api/planning/projects?unknown=1&status=bad', {
        headers: BEARER_HEADERS,
      })
    );

    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(body.error).toBe('Bad Request');
    expect(body.details.length).toBeGreaterThan(0);
  });

  it('returns 500 without leaking DB or env details on failure', async () => {
    mocks.createAdminClient.mockImplementation(() => {
      throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY');
    });

    const res = await GET(
      new Request('http://localhost/api/planning/projects', { headers: BEARER_HEADERS })
    );
    const text = await res.text();

    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(text).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(
      /SUPABASE_SERVICE_ROLE_KEY|lifeos_test_secret_token/
    );
  });
});

describe('POST /api/planning/projects', () => {
  beforeEach(() => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: USER_ID,
      method: 'bearer',
      tokenId: 'tok-1',
      scopes: ['planning:write'],
    });
  });

  it('returns 201 { project } with default status=todo and null optionals', async () => {
    const db = fakeSupabase();
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await POST(
      new Request('http://localhost/api/planning/projects', {
        method: 'POST',
        headers: BEARER_HEADERS,
        body: JSON.stringify({ period_id: PERIOD_ID, title: '  My Project  ' }),
      })
    );

    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json();
    expect(body).toEqual({
      project: {
        id: PROJECT_ID,
        period_id: PERIOD_ID,
        goal_id: null,
        title: 'My Project',
        deadline: null,
        priority: null,
        notes: null,
        status: 'todo',
      },
    });
    expect(body.project).not.toHaveProperty('user_id');
    expect(db.getLastInserted()).toEqual({
      user_id: USER_ID,
      period_id: PERIOD_ID,
      goal_id: null,
      title: 'My Project',
      deadline: null,
      priority: null,
      notes: null,
      status: 'todo',
    });
  });

  it('returns 400 on malformed JSON, unknown fields, or unowned period_id/goal_id', async () => {
    const badJson = await POST(
      new Request('http://localhost/api/planning/projects', {
        method: 'POST',
        headers: BEARER_HEADERS,
        body: '{invalid',
      })
    );
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get('Cache-Control')).toBe('no-store');

    const unknownField = await POST(
      new Request('http://localhost/api/planning/projects', {
        method: 'POST',
        headers: BEARER_HEADERS,
        body: JSON.stringify({ period_id: PERIOD_ID, title: 'Ok', user_id: USER_ID }),
      })
    );
    expect(unknownField.status).toBe(400);

    const db = fakeSupabase({ ownedPeriods: new Set(), ownedGoals: new Set() });
    mocks.createAdminClient.mockReturnValue(db.client);
    const unowned = await POST(
      new Request('http://localhost/api/planning/projects', {
        method: 'POST',
        headers: BEARER_HEADERS,
        body: JSON.stringify({ period_id: PERIOD_ID, goal_id: GOAL_ID, title: 'Ok' }),
      })
    );
    expect(unowned.status).toBe(400);
    expect(await unowned.json()).toEqual({
      error: 'Bad Request',
      details: [
        { field: 'period_id', message: 'Referenced period_id does not exist' },
        { field: 'goal_id', message: 'Referenced goal_id does not exist' },
      ],
    });
  });

  it('returns 500 without leaking SQL details when insert fails', async () => {
    const db = fakeSupabase({
      insertResult: { data: null, error: { message: 'insert into projects failed' } },
    });
    mocks.createAdminClient.mockReturnValue(db.client);

    const res = await POST(
      new Request('http://localhost/api/planning/projects', {
        method: 'POST',
        headers: BEARER_HEADERS,
        body: JSON.stringify({ period_id: PERIOD_ID, title: 'Ok' }),
      })
    );

    const text = await res.text();
    expect(res.status).toBe(500);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(text).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/insert into projects failed/);
  });
});

describe('disallowed methods on /api/planning/projects', () => {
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
