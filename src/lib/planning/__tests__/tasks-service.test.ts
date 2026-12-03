import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TASK_SELECT_COLUMNS,
  createTask,
  deleteTask,
  getTaskById,
  listTasks,
  updateTask,
  validateCreateTaskInput,
  validatePatchTaskInput,
  validateTaskListQuery,
} from '../tasks-service';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const TOKEN_ID = '22222222-2222-2222-2222-222222222222';
const PERIOD_ID = '33333333-3333-3333-3333-333333333333';
const PROJECT_ID = '44444444-4444-4444-4444-444444444444';
const GOAL_ID = '55555555-5555-5555-5555-555555555555';
const TASK_ID = '66666666-6666-6666-6666-666666666666';
const ARCHIVE_ID = '77777777-7777-7777-7777-777777777777';

interface Call {
  method: string;
  args: unknown[];
}

type QueryResponse = { data: unknown; error: unknown };

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TASK_ID,
    period_id: PERIOD_ID,
    project_id: null,
    goal_id: null,
    title: 'Write specs',
    deadline: null,
    priority: null,
    notes: null,
    status: 'todo',
    ...overrides,
  };
}

function createFakeSupabase(handlers: {
  from?: (table: string) => QueryResponse | Promise<QueryResponse>;
  rpc?: (fn: string, params: Record<string, unknown>) => QueryResponse | Promise<QueryResponse>;
}) {
  const calls: Call[] = [];

  const client = {
    from: (table: string) => {
      calls.push({ method: 'from', args: [table] });

      const getResult = async (): Promise<QueryResponse> => {
        if (!handlers.from) {
          throw new Error(`Unexpected from(${table})`);
        }
        return handlers.from(table);
      };

      const builder: Record<string, unknown> = {
        select: (...args: unknown[]) => {
          calls.push({ method: 'select', args });
          return builder;
        },
        insert: (...args: unknown[]) => {
          calls.push({ method: 'insert', args });
          return builder;
        },
        update: (...args: unknown[]) => {
          calls.push({ method: 'update', args });
          return builder;
        },
        eq: (...args: unknown[]) => {
          calls.push({ method: 'eq', args });
          return builder;
        },
        in: (...args: unknown[]) => {
          calls.push({ method: 'in', args });
          return builder;
        },
        maybeSingle: async () => {
          calls.push({ method: 'maybeSingle', args: [] });
          return getResult();
        },
        single: async () => {
          calls.push({ method: 'single', args: [] });
          return getResult();
        },
        then: (
          onFulfilled?: (value: QueryResponse) => unknown,
          onRejected?: (reason: unknown) => unknown
        ) => getResult().then(onFulfilled, onRejected),
      };

      return builder;
    },
    rpc: async (fn: string, params: Record<string, unknown>) => {
      calls.push({ method: 'rpc', args: [fn, params] });
      if (!handlers.rpc) {
        throw new Error(`Unexpected rpc(${fn})`);
      }
      return handlers.rpc(fn, params);
    },
  };

  return { client: client as unknown as SupabaseClient, calls };
}

describe('validateTaskListQuery', () => {
  it('accepts empty query parameters', () => {
    expect(validateTaskListQuery(new URLSearchParams())).toEqual({ ok: true, value: {} });
  });

  it('accepts valid period_id, project_id, goal_id, and status filters including pending', () => {
    const params = new URLSearchParams({
      period_id: PERIOD_ID,
      project_id: PROJECT_ID,
      goal_id: GOAL_ID,
      status: 'todo,in-progress,pending,done',
    });

    expect(validateTaskListQuery(params)).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        project_id: PROJECT_ID,
        goal_id: GOAL_ID,
        statuses: ['todo', 'in-progress', 'pending', 'done'],
      },
    });
  });

  it('rejects unknown, duplicate, invalid UUID, and invalid status parameters', () => {
    const unknown = validateTaskListQuery(new URLSearchParams('foo=bar'));
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.details[0].field).toBe('foo');

    const dup = validateTaskListQuery(new URLSearchParams(`period_id=${PERIOD_ID}&period_id=${PERIOD_ID}`));
    expect(dup.ok).toBe(false);

    const badUuid = validateTaskListQuery(new URLSearchParams('project_id=not-a-uuid'));
    expect(badUuid.ok).toBe(false);
    if (!badUuid.ok) expect(badUuid.details[0].field).toBe('project_id');

    const badStatus = validateTaskListQuery(new URLSearchParams('status=todo,archived'));
    expect(badStatus.ok).toBe(false);
    if (!badStatus.ok) expect(badStatus.details[0].field).toBe('status');

    const emptyStatus = validateTaskListQuery(new URLSearchParams('status='));
    expect(emptyStatus.ok).toBe(false);
  });
});

describe('validateCreateTaskInput', () => {
  it('applies status default "todo" (not "To Do") and null for omitted optional fields', () => {
    const res = validateCreateTaskInput({
      period_id: PERIOD_ID,
      title: '  Write tests  ',
    });

    expect(res).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        project_id: null,
        goal_id: null,
        title: 'Write tests',
        deadline: null,
        priority: null,
        notes: null,
        status: 'todo',
      },
    });
  });

  it('accepts all allowed fields including status "pending"', () => {
    const res = validateCreateTaskInput({
      period_id: PERIOD_ID,
      project_id: PROJECT_ID,
      goal_id: GOAL_ID,
      title: 'Ship Step 4',
      deadline: '2026-12-31',
      priority: 'P0',
      notes: 'Details',
      status: 'pending',
    });

    expect(res).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        project_id: PROJECT_ID,
        goal_id: GOAL_ID,
        title: 'Ship Step 4',
        deadline: '2026-12-31',
        priority: 'P0',
        notes: 'Details',
        status: 'pending',
      },
    });
  });

  it('rejects missing required fields, null required/status fields, and unknown fields', () => {
    const missing = validateCreateTaskInput({});
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.details.map((d) => d.field)).toEqual(['period_id', 'title']);
    }

    const withSystemAndNull = validateCreateTaskInput({
      period_id: null,
      title: null,
      status: null,
      id: TASK_ID,
      user_id: USER_ID,
      created_at: '2026-12-03T00:00:00Z',
      updated_at: '2026-12-03T00:00:00Z',
      extra: 123,
    });
    expect(withSystemAndNull.ok).toBe(false);
    if (!withSystemAndNull.ok) {
      expect(withSystemAndNull.details.map((d) => d.field)).toEqual([
        'id',
        'user_id',
        'created_at',
        'updated_at',
        'extra',
        'period_id',
        'title',
        'status',
      ]);
    }
  });

  it('rejects invalid deadline, priority, notes length, and title length', () => {
    const res = validateCreateTaskInput({
      period_id: PERIOD_ID,
      title: '   ',
      deadline: '2026-02-30',
      priority: 'P3',
      notes: 'x'.repeat(10001),
      status: 'To Do',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.details.map((d) => d.field)).toEqual([
        'title',
        'deadline',
        'priority',
        'notes',
        'status',
      ]);
    }
  });
});

describe('validatePatchTaskInput', () => {
  it('rejects empty body {}', () => {
    const res = validatePatchTaskInput({});
    expect(res.ok).toBe(false);
  });

  it('allows partial updates and clearing nullable fields with null', () => {
    const res = validatePatchTaskInput({
      title: '  Updated  ',
      project_id: null,
      goal_id: null,
      deadline: null,
      priority: null,
      notes: null,
      status: 'in-progress',
    });

    expect(res).toEqual({
      ok: true,
      value: {
        title: 'Updated',
        project_id: null,
        goal_id: null,
        deadline: null,
        priority: null,
        notes: null,
        status: 'in-progress',
      },
    });
  });

  it('rejects null for period_id, title, and status, and rejects unknown fields', () => {
    const res = validatePatchTaskInput({
      period_id: null,
      title: null,
      status: null,
      user_id: USER_ID,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.details.map((d) => d.field)).toEqual(['user_id', 'period_id', 'title', 'status']);
    }
  });
});

describe('tasks-service DB operations', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('listTasks filters by user_id and optional filters, excludes user_id, and sorts results', async () => {
    const rowLate = makeRow({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      title: 'Late',
      deadline: '2026-12-10',
      priority: 'P0',
      user_id: USER_ID,
    });
    const rowEarlyP1 = makeRow({
      id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      title: 'Early P1',
      deadline: '2026-12-05',
      priority: 'P1',
    });
    const rowEarlyP0 = makeRow({
      id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      title: 'Early P0',
      deadline: '2026-12-05',
      priority: 'P0',
      notes: 'Keep me',
    });
    const rowNoDeadline = makeRow({
      id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      title: 'No deadline',
      deadline: null,
      priority: 'P0',
    });

    const { client, calls } = createFakeSupabase({
      from: () => ({ data: [rowNoDeadline, rowLate, rowEarlyP1, rowEarlyP0], error: null }),
    });

    const result = await listTasks(client, USER_ID, {
      period_id: PERIOD_ID,
      project_id: PROJECT_ID,
      goal_id: GOAL_ID,
      statuses: ['todo', 'pending'],
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.tasks.map((t) => t.id)).toEqual([
        rowEarlyP0.id,
        rowEarlyP1.id,
        rowLate.id,
        rowNoDeadline.id,
      ]);
      expect(result.tasks[0].notes).toBe('Keep me');
      for (const task of result.tasks) {
        expect('user_id' in task).toBe(false);
      }
    }

    expect(calls).toEqual([
      { method: 'from', args: ['tasks'] },
      { method: 'select', args: [TASK_SELECT_COLUMNS] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'eq', args: ['period_id', PERIOD_ID] },
      { method: 'eq', args: ['project_id', PROJECT_ID] },
      { method: 'eq', args: ['goal_id', GOAL_ID] },
      { method: 'in', args: ['status', ['todo', 'pending']] },
    ]);
  });

  it('listTasks returns internal error without leaking DB error details', async () => {
    const { client } = createFakeSupabase({
      from: () => ({ data: null, error: { message: 'relation tasks fail', code: '42P01' } }),
    });

    const result = await listTasks(client, USER_ID, {});
    expect(result).toEqual({ ok: false, kind: 'internal' });
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/relation tasks fail|42P01/);
  });

  it('getTaskById short-circuits non-UUID ids and filters by id and user_id', async () => {
    const { client: badClient, calls: badCalls } = createFakeSupabase({});
    expect(await getTaskById(badClient, USER_ID, 'not-uuid')).toEqual({
      ok: false,
      kind: 'not_found',
    });
    expect(badCalls).toEqual([]);

    const { client: missingClient } = createFakeSupabase({
      from: () => ({ data: null, error: null }),
    });
    expect(await getTaskById(missingClient, USER_ID, TASK_ID)).toEqual({
      ok: false,
      kind: 'not_found',
    });

    const { client: okClient, calls: okCalls } = createFakeSupabase({
      from: () => ({ data: makeRow({ user_id: USER_ID, notes: 'Note' }), error: null }),
    });
    const found = await getTaskById(okClient, USER_ID, TASK_ID);
    expect(found).toEqual({ ok: true, task: makeRow({ notes: 'Note' }) });
    expect(okCalls).toEqual([
      { method: 'from', args: ['tasks'] },
      { method: 'select', args: [TASK_SELECT_COLUMNS] },
      { method: 'eq', args: ['id', TASK_ID] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'maybeSingle', args: [] },
    ]);
  });

  it('createTask verifies ownership of period_id, project_id, goal_id and inserts with user_id', async () => {
    const { client, calls } = createFakeSupabase({
      from: (table) => {
        if (table === 'periods') return { data: { id: PERIOD_ID }, error: null };
        if (table === 'projects') return { data: { id: PROJECT_ID }, error: null };
        if (table === 'goals') return { data: { id: GOAL_ID }, error: null };
        return {
          data: makeRow({ project_id: PROJECT_ID, goal_id: GOAL_ID, status: 'pending' }),
          error: null,
        };
      },
    });

    const res = await createTask(client, USER_ID, {
      period_id: PERIOD_ID,
      project_id: PROJECT_ID,
      goal_id: GOAL_ID,
      title: 'Write specs',
      deadline: null,
      priority: null,
      notes: null,
      status: 'pending',
    });

    expect(res).toEqual({
      ok: true,
      task: makeRow({ project_id: PROJECT_ID, goal_id: GOAL_ID, status: 'pending' }),
    });
    expect(calls).toContainEqual({
      method: 'insert',
      args: [
        {
          user_id: USER_ID,
          period_id: PERIOD_ID,
          project_id: PROJECT_ID,
          goal_id: GOAL_ID,
          title: 'Write specs',
          deadline: null,
          priority: null,
          notes: null,
          status: 'pending',
        },
      ],
    });
  });

  it('createTask rejects unowned or missing period_id/project_id/goal_id with bad_request without inserting', async () => {
    const { client, calls } = createFakeSupabase({
      from: (table) => {
        if (table === 'periods') return { data: { id: PERIOD_ID }, error: null };
        if (table === 'projects') return { data: null, error: null };
        if (table === 'goals') return { data: null, error: null };
        throw new Error('Should not insert');
      },
    });

    const res = await createTask(client, USER_ID, {
      period_id: PERIOD_ID,
      project_id: PROJECT_ID,
      goal_id: GOAL_ID,
      title: 'Task',
      deadline: null,
      priority: null,
      notes: null,
      status: 'todo',
    });

    expect(res.ok).toBe(false);
    if (!res.ok && res.kind === 'bad_request') {
      expect(res.details.map((d) => d.field)).toEqual(['project_id', 'goal_id']);
    } else {
      throw new Error('Expected bad_request');
    }
    expect(calls.some((c) => c.method === 'insert')).toBe(false);
  });

  it('updateTask skips ownership checks for null references and checks non-null references', async () => {
    const { client: unlinkingClient, calls: unlinkCalls } = createFakeSupabase({
      from: (table) => {
        if (table !== 'tasks') throw new Error(`Unexpected ownership check on ${table}`);
        return { data: makeRow({ project_id: null, goal_id: null }), error: null };
      },
    });

    const unlinkRes = await updateTask(unlinkingClient, USER_ID, TASK_ID, {
      project_id: null,
      goal_id: null,
    });
    expect(unlinkRes).toEqual({ ok: true, task: makeRow() });
    expect(unlinkCalls.filter((c) => c.method === 'from').map((c) => c.args[0])).toEqual(['tasks']);

    const { client: crossUserRefClient, calls: refCalls } = createFakeSupabase({
      from: (table) => {
        if (table === 'periods') return { data: null, error: null };
        throw new Error('Should not update tasks');
      },
    });

    const refRes = await updateTask(crossUserRefClient, USER_ID, TASK_ID, {
      period_id: PERIOD_ID,
    });
    expect(refRes.ok).toBe(false);
    if (!refRes.ok && refRes.kind === 'bad_request') {
      expect(refRes.details.map((d) => d.field)).toEqual(['period_id']);
    } else {
      throw new Error('Expected bad_request');
    }
    expect(refCalls.some((c) => c.method === 'update')).toBe(false);
  });

  it('updateTask returns not_found when target task is missing or owned by another user', async () => {
    const { client } = createFakeSupabase({
      from: () => ({ data: null, error: null }),
    });

    expect(await updateTask(client, USER_ID, TASK_ID, { title: 'New' })).toEqual({
      ok: false,
      kind: 'not_found',
    });
  });

  it('deleteTask calls delete_planning_record RPC and handles deleted, not_found, and errors', async () => {
    const { client: okClient, calls } = createFakeSupabase({
      rpc: () => ({
        data: { status: 'deleted', id: TASK_ID, archive_id: ARCHIVE_ID },
        error: null,
      }),
    });

    expect(await deleteTask(okClient, USER_ID, TASK_ID, TOKEN_ID)).toEqual({
      ok: true,
      deleted: { id: TASK_ID, archive_id: ARCHIVE_ID },
    });
    expect(calls).toEqual([
      {
        method: 'rpc',
        args: [
          'delete_planning_record',
          {
            p_table_name: 'tasks',
            p_record_id: TASK_ID,
            p_user_id: USER_ID,
            p_token_id: TOKEN_ID,
          },
        ],
      },
    ]);

    const { client: missingClient } = createFakeSupabase({
      rpc: () => ({ data: { status: 'not_found' }, error: null }),
    });
    expect(await deleteTask(missingClient, USER_ID, TASK_ID, null)).toEqual({
      ok: false,
      kind: 'not_found',
    });

    const { client: errClient } = createFakeSupabase({
      rpc: () => ({ data: null, error: { message: 'db boom' } }),
    });
    expect(await deleteTask(errClient, USER_ID, TASK_ID, TOKEN_ID)).toEqual({
      ok: false,
      kind: 'internal',
    });
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/db boom/);
  });
});
