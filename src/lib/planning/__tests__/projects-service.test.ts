import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  PROJECT_SELECT_COLUMNS,
  createProject,
  deleteProject,
  getProjectById,
  listProjects,
  updateProject,
  validateCreateProjectInput,
  validateListProjectsQuery,
  validateUpdateProjectInput,
} from '../projects-service';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const TOKEN_ID = '22222222-2222-2222-2222-222222222222';
const PERIOD_ID = '33333333-3333-3333-3333-333333333333';
const GOAL_ID = '44444444-4444-4444-4444-444444444444';
const PROJECT_ID = '55555555-5555-5555-5555-555555555555';

function makeProjectRow(overrides: Record<string, unknown> = {}) {
  return {
    id: PROJECT_ID,
    period_id: PERIOD_ID,
    goal_id: null,
    title: 'Ship Planning API',
    deadline: null,
    priority: null,
    notes: null,
    status: 'todo',
    ...overrides,
  };
}

describe('validateListProjectsQuery', () => {
  it('accepts empty query parameters', () => {
    const res = validateListProjectsQuery(new URLSearchParams());
    expect(res).toEqual({ ok: true, value: {} });
  });

  it('accepts valid period_id, goal_id, and comma-separated status including pending', () => {
    const res = validateListProjectsQuery(
      new URLSearchParams({
        period_id: PERIOD_ID,
        goal_id: GOAL_ID,
        status: 'todo,in-progress,pending,done,todo',
      })
    );
    expect(res).toEqual({
      ok: true,
      value: {
        periodId: PERIOD_ID,
        goalId: GOAL_ID,
        statuses: ['todo', 'in-progress', 'pending', 'done'],
      },
    });
  });

  it('rejects unknown, duplicate, or invalid query parameters', () => {
    expect(validateListProjectsQuery(new URLSearchParams({ foo: 'bar' })).ok).toBe(false);

    const dup = new URLSearchParams();
    dup.append('period_id', PERIOD_ID);
    dup.append('period_id', PERIOD_ID);
    expect(validateListProjectsQuery(dup).ok).toBe(false);

    expect(
      validateListProjectsQuery(new URLSearchParams({ period_id: 'bad-uuid' }))
    ).toEqual({
      ok: false,
      details: [{ field: 'period_id', message: 'period_id must be a valid UUID' }],
    });

    expect(validateListProjectsQuery(new URLSearchParams({ goal_id: 'bad-uuid' }))).toEqual({
      ok: false,
      details: [{ field: 'goal_id', message: 'goal_id must be a valid UUID' }],
    });

    expect(validateListProjectsQuery(new URLSearchParams({ status: 'todo,invalid' })).ok).toBe(
      false
    );
    expect(validateListProjectsQuery(new URLSearchParams({ status: '' })).ok).toBe(false);
  });
});

describe('validateCreateProjectInput', () => {
  it('applies defaults (status=todo, optionals=null) and trims title', () => {
    const res = validateCreateProjectInput({
      period_id: PERIOD_ID,
      title: '  Build projects API  ',
    });

    expect(res).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        goal_id: null,
        title: 'Build projects API',
        deadline: null,
        priority: null,
        notes: null,
        status: 'todo',
      },
    });
  });

  it('accepts all valid optional fields including status=pending', () => {
    const notes = 'n'.repeat(10000);
    const res = validateCreateProjectInput({
      period_id: PERIOD_ID,
      goal_id: GOAL_ID,
      title: 'Project X',
      deadline: '2026-12-31',
      priority: 'P0',
      notes,
      status: 'pending',
    });

    expect(res).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        goal_id: GOAL_ID,
        title: 'Project X',
        deadline: '2026-12-31',
        priority: 'P0',
        notes,
        status: 'pending',
      },
    });
  });

  it('rejects unknown fields including system-managed fields', () => {
    const res = validateCreateProjectInput({
      period_id: PERIOD_ID,
      title: 'Project X',
      id: PROJECT_ID,
      user_id: USER_ID,
      project_id: PROJECT_ID,
      extra: true,
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.details.map((d) => d.field)).toEqual(['id', 'user_id', 'project_id', 'extra']);
    }
  });

  it('rejects missing or invalid required and optional fields', () => {
    expect(validateCreateProjectInput({}).ok).toBe(false);
    expect(validateCreateProjectInput({ period_id: null, title: 'A' }).ok).toBe(false);
    expect(validateCreateProjectInput({ period_id: 'bad', title: 'A' }).ok).toBe(false);
    expect(validateCreateProjectInput({ period_id: PERIOD_ID, title: '   ' }).ok).toBe(false);
    expect(
      validateCreateProjectInput({ period_id: PERIOD_ID, title: 'a'.repeat(201) }).ok
    ).toBe(false);
    expect(
      validateCreateProjectInput({ period_id: PERIOD_ID, title: 'A', goal_id: 'bad' }).ok
    ).toBe(false);
    expect(
      validateCreateProjectInput({ period_id: PERIOD_ID, title: 'A', deadline: '2026-02-30' }).ok
    ).toBe(false);
    expect(
      validateCreateProjectInput({ period_id: PERIOD_ID, title: 'A', priority: 'P9' }).ok
    ).toBe(false);
    expect(
      validateCreateProjectInput({
        period_id: PERIOD_ID,
        title: 'A',
        notes: 'x'.repeat(10001),
      }).ok
    ).toBe(false);
    expect(
      validateCreateProjectInput({ period_id: PERIOD_ID, title: 'A', status: null }).ok
    ).toBe(false);
    expect(
      validateCreateProjectInput({ period_id: PERIOD_ID, title: 'A', status: 'To Do' }).ok
    ).toBe(false);
  });
});

describe('validateUpdateProjectInput', () => {
  it('rejects empty patch payloads', () => {
    expect(validateUpdateProjectInput({})).toEqual({
      ok: false,
      details: [{ field: 'body', message: 'At least one updatable field is required' }],
    });
  });

  it('accepts partial updates and allows null on nullable fields only', () => {
    expect(
      validateUpdateProjectInput({
        title: '  Updated Title  ',
        goal_id: null,
        deadline: null,
        priority: null,
        notes: null,
        status: 'pending',
      })
    ).toEqual({
      ok: true,
      value: {
        title: 'Updated Title',
        goal_id: null,
        deadline: null,
        priority: null,
        notes: null,
        status: 'pending',
      },
    });
  });

  it('rejects null on required fields and unknown fields', () => {
    expect(validateUpdateProjectInput({ period_id: null }).ok).toBe(false);
    expect(validateUpdateProjectInput({ title: null }).ok).toBe(false);
    expect(validateUpdateProjectInput({ status: null }).ok).toBe(false);
    expect(validateUpdateProjectInput({ user_id: USER_ID }).ok).toBe(false);
  });
});

describe('listProjects', () => {
  it('queries with user_id and optional filters, omits user_id, and sorts deterministically', async () => {
    const eqCalls: Array<[string, unknown]> = [];
    const inCalls: Array<[string, unknown[]]> = [];
    const selectCalls: string[] = [];

    const rows = [
      makeProjectRow({ id: 'p-none', title: 'Z', deadline: null, priority: 'P0', user_id: USER_ID }),
      makeProjectRow({ id: 'p-b', title: 'B', deadline: '2026-12-10', priority: 'P1' }),
      makeProjectRow({ id: 'p-a', title: 'A', deadline: '2026-12-10', priority: 'P0' }),
    ];

    const builder = {
      select: (cols: string) => {
        selectCalls.push(cols);
        return builder;
      },
      eq: (col: string, val: unknown) => {
        eqCalls.push([col, val]);
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        inCalls.push([col, vals]);
        return builder;
      },
      then: (resolve: (val: { data: unknown; error: null }) => void) =>
        resolve({ data: rows, error: null }),
    };

    const client = { from: () => builder } as unknown as SupabaseClient;

    const result = await listProjects(client, USER_ID, {
      periodId: PERIOD_ID,
      goalId: GOAL_ID,
      statuses: ['todo', 'pending'],
    });

    expect(selectCalls).toEqual([PROJECT_SELECT_COLUMNS]);
    expect(eqCalls).toEqual([
      ['user_id', USER_ID],
      ['period_id', PERIOD_ID],
      ['goal_id', GOAL_ID],
    ]);
    expect(inCalls).toEqual([['status', ['todo', 'pending']]]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.projects.map((p) => p.id)).toEqual(['p-a', 'p-b', 'p-none']);
      expect(result.projects[2]).not.toHaveProperty('user_id');
    }
  });

  it('returns internal error on DB error without leaking DB details', async () => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      then: (resolve: (val: { data: null; error: unknown }) => void) =>
        resolve({ data: null, error: { message: 'secret sql error' } }),
    };
    const client = { from: () => builder } as unknown as SupabaseClient;

    const result = await listProjects(client, USER_ID);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('internal');
    }
  });
});

describe('createProject', () => {
  function fakeCreateClient(opts: {
    periodOwned?: boolean;
    goalOwned?: boolean;
    insertResult?: { data: unknown; error: unknown };
  }) {
    const calls: Array<{ table: string; op: string; payload?: unknown }> = [];
    const client = {
      from: (table: string) => {
        if (table === 'periods' || table === 'goals') {
          const exists = table === 'periods' ? opts.periodOwned ?? true : opts.goalOwned ?? true;
          const builder = {
            select: () => builder,
            eq: () => builder,
            maybeSingle: async () => {
              calls.push({ table, op: 'verify' });
              return { data: exists ? { id: 'ok' } : null, error: null };
            },
          };
          return builder;
        }
        return {
          insert: (payload: unknown) => {
            calls.push({ table, op: 'insert', payload });
            return {
              select: () => ({
                single: async () =>
                  opts.insertResult ?? { data: makeProjectRow(), error: null },
              }),
            };
          },
        };
      },
    };
    return { client: client as unknown as SupabaseClient, calls };
  }

  it('verifies period_id and non-null goal_id, inserts with user_id, and returns project', async () => {
    const { client, calls } = fakeCreateClient({ periodOwned: true, goalOwned: true });

    const res = await createProject(client, USER_ID, {
      period_id: PERIOD_ID,
      goal_id: GOAL_ID,
      title: 'New Project',
      deadline: '2026-12-20',
      priority: 'P1',
      notes: 'Note',
      status: 'todo',
    });

    expect(res).toEqual({ ok: true, project: makeProjectRow() });
    expect(calls).toEqual([
      { table: 'periods', op: 'verify' },
      { table: 'goals', op: 'verify' },
      {
        table: 'projects',
        op: 'insert',
        payload: {
          user_id: USER_ID,
          period_id: PERIOD_ID,
          goal_id: GOAL_ID,
          title: 'New Project',
          deadline: '2026-12-20',
          priority: 'P1',
          notes: 'Note',
          status: 'todo',
        },
      },
    ]);
  });

  it('skips goal_id ownership check when goal_id is null', async () => {
    const { client, calls } = fakeCreateClient({ periodOwned: true });

    const res = await createProject(client, USER_ID, {
      period_id: PERIOD_ID,
      goal_id: null,
      title: 'No Goal Project',
      deadline: null,
      priority: null,
      notes: null,
      status: 'todo',
    });

    expect(res.ok).toBe(true);
    expect(calls.map((c) => c.table)).toEqual(['periods', 'projects']);
  });

  it('returns bad_request when period_id or goal_id does not belong to user', async () => {
    const { client, calls } = fakeCreateClient({ periodOwned: false, goalOwned: false });

    const res = await createProject(client, USER_ID, {
      period_id: PERIOD_ID,
      goal_id: GOAL_ID,
      title: 'Bad Refs',
      deadline: null,
      priority: null,
      notes: null,
      status: 'todo',
    });

    expect(res).toEqual({
      ok: false,
      kind: 'bad_request',
      details: [
        { field: 'period_id', message: 'Referenced period_id does not exist' },
        { field: 'goal_id', message: 'Referenced goal_id does not exist' },
      ],
    });
    expect(calls.some((c) => c.op === 'insert')).toBe(false);
  });
});

describe('getProjectById & updateProject', () => {
  it('returns not_found without querying DB when id is not a UUID', async () => {
    const from = vi.fn();
    const client = { from } as unknown as SupabaseClient;

    expect(await getProjectById(client, USER_ID, 'not-a-uuid')).toEqual({
      ok: false,
      kind: 'not_found',
    });
    expect(await updateProject(client, USER_ID, 'not-a-uuid', { title: 'X' })).toEqual({
      ok: false,
      kind: 'not_found',
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('updates owned project and returns not_found when missing', async () => {
    const maybeSingle = vi
      .fn()
      .mockResolvedValueOnce({ data: makeProjectRow({ title: 'Updated' }), error: null })
      .mockResolvedValueOnce({ data: null, error: null });

    const builder = {
      update: () => builder,
      eq: () => builder,
      select: () => builder,
      maybeSingle,
    };
    const client = { from: () => builder } as unknown as SupabaseClient;

    expect(await updateProject(client, USER_ID, PROJECT_ID, { title: 'Updated' })).toEqual({
      ok: true,
      project: makeProjectRow({ title: 'Updated' }),
    });
    expect(await updateProject(client, USER_ID, PROJECT_ID, { title: 'Updated' })).toEqual({
      ok: false,
      kind: 'not_found',
    });
  });
});

describe('deleteProject', () => {
  it('returns not_found without calling RPC when id is not a UUID', async () => {
    const rpc = vi.fn();
    const client = { rpc } as unknown as SupabaseClient;

    const res = await deleteProject(client, USER_ID, TOKEN_ID, 'bad-id');

    expect(res).toEqual({ ok: false, kind: 'not_found' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('calls delete_planning_record RPC and maps deleted / not_found / error responses', async () => {
    const archiveId = '66666666-6666-6666-6666-666666666666';
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({
        data: { status: 'deleted', id: PROJECT_ID, archive_id: archiveId },
        error: null,
      })
      .mockResolvedValueOnce({ data: { status: 'not_found' }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'rpc failed' } });
    const client = { rpc } as unknown as SupabaseClient;

    const okRes = await deleteProject(client, USER_ID, TOKEN_ID, PROJECT_ID);
    expect(okRes).toEqual({ ok: true, deleted: { id: PROJECT_ID, archive_id: archiveId } });
    expect(rpc).toHaveBeenNthCalledWith(1, 'delete_planning_record', {
      p_table_name: 'projects',
      p_record_id: PROJECT_ID,
      p_user_id: USER_ID,
      p_token_id: TOKEN_ID,
    });

    const notFoundRes = await deleteProject(client, USER_ID, null, PROJECT_ID);
    expect(notFoundRes).toEqual({ ok: false, kind: 'not_found' });
    expect(rpc).toHaveBeenNthCalledWith(2, 'delete_planning_record', {
      p_table_name: 'projects',
      p_record_id: PROJECT_ID,
      p_user_id: USER_ID,
      p_token_id: null,
    });

    const errRes = await deleteProject(client, USER_ID, TOKEN_ID, PROJECT_ID);
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) {
      expect(errRes.kind).toBe('internal');
    }
  });
});
