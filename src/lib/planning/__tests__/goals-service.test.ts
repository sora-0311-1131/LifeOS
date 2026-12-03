import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createGoal,
  deleteGoal,
  getGoalById,
  GOAL_SELECT_COLUMNS,
  listGoals,
  updateGoal,
  validateCreateGoalBody,
  validateListGoalsQuery,
  validateUpdateGoalBody,
} from '../goals-service';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const PERIOD_ID = '22222222-2222-2222-2222-222222222222';
const PERIOD_ID_2 = '33333333-3333-3333-3333-333333333333';
const GOAL_ID = '44444444-4444-4444-4444-444444444444';
const ARCHIVE_ID = '55555555-5555-5555-5555-555555555555';
const TOKEN_ID = '66666666-6666-6666-6666-666666666666';

interface QueryCall {
  method: string;
  args: unknown[];
}

function createFakeGoalsSupabase(options: {
  listResult?: { data: unknown; error: unknown };
  singleGoalResult?: { data: unknown; error: unknown };
  ownershipResult?: { data: unknown; error: unknown };
  insertResult?: { data: unknown; error: unknown };
  updateResult?: { data: unknown; error: unknown };
  rpcResult?: { data: unknown; error: unknown };
}) {
  const calls: QueryCall[] = [];

  const client = {
    from: (table: string) => {
      calls.push({ method: 'from', args: [table] });

      if (table === 'periods') {
        const builder = {
          select: (...args: unknown[]) => {
            calls.push({ method: 'select', args });
            return builder;
          },
          eq: (...args: unknown[]) => {
            calls.push({ method: 'eq', args });
            return builder;
          },
          maybeSingle: async () => {
            calls.push({ method: 'maybeSingle', args: [] });
            return options.ownershipResult ?? { data: { id: PERIOD_ID }, error: null };
          },
        };
        return builder;
      }

      let mode: 'select' | 'insert' | 'update' = 'select';
      const builder = {
        select: (...args: unknown[]) => {
          calls.push({ method: 'select', args });
          return builder;
        },
        insert: (...args: unknown[]) => {
          mode = 'insert';
          calls.push({ method: 'insert', args });
          return builder;
        },
        update: (...args: unknown[]) => {
          mode = 'update';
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
          if (mode === 'update') {
            return options.updateResult ?? { data: null, error: null };
          }
          return options.singleGoalResult ?? { data: null, error: null };
        },
        single: async () => {
          calls.push({ method: 'single', args: [] });
          return options.insertResult ?? { data: null, error: null };
        },
        then: (resolve: (value: { data: unknown; error: unknown }) => void) => {
          resolve(options.listResult ?? { data: [], error: null });
        },
      };
      return builder;
    },
    rpc: async (fnName: string, params: unknown) => {
      calls.push({ method: 'rpc', args: [fnName, params] });
      return options.rpcResult ?? { data: null, error: null };
    },
  };

  return { client: client as unknown as SupabaseClient, calls };
}

describe('validateListGoalsQuery', () => {
  it('accepts empty query params', () => {
    expect(validateListGoalsQuery(new URLSearchParams())).toEqual({
      ok: true,
      value: {},
    });
  });

  it('accepts valid period_id and comma-separated goal statuses', () => {
    const params = new URLSearchParams({
      period_id: PERIOD_ID,
      status: 'todo,in-progress,done',
    });
    expect(validateListGoalsQuery(params)).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        status: ['todo', 'in-progress', 'done'],
      },
    });
  });

  it('rejects pending status in goals filter', () => {
    expect(validateListGoalsQuery(new URLSearchParams({ status: 'pending' })).ok).toBe(false);
    expect(validateListGoalsQuery(new URLSearchParams({ status: 'todo,pending' })).ok).toBe(false);
  });

  it('rejects unknown, duplicate, or invalid query parameters', () => {
    expect(validateListGoalsQuery(new URLSearchParams({ goal_id: GOAL_ID })).ok).toBe(false);
    expect(validateListGoalsQuery(new URLSearchParams({ period_id: 'not-uuid' })).ok).toBe(false);
    expect(validateListGoalsQuery(new URLSearchParams({ status: '' })).ok).toBe(false);
    expect(validateListGoalsQuery(new URLSearchParams('status=todo&status=done')).ok).toBe(false);
  });
});

describe('validateCreateGoalBody', () => {
  it('applies default status todo and null optional fields and trims title', () => {
    const result = validateCreateGoalBody({
      period_id: PERIOD_ID,
      title: '  Ship Planning API  ',
    });

    expect(result).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        title: 'Ship Planning API',
        deadline: null,
        priority: null,
        notes: null,
        status: 'todo',
      },
    });
  });

  it('accepts all valid optional fields including notes', () => {
    const result = validateCreateGoalBody({
      period_id: PERIOD_ID,
      title: 'Goal A',
      deadline: '2026-12-31',
      priority: 'P0',
      notes: 'Focus on quality',
      status: 'in-progress',
    });

    expect(result).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        title: 'Goal A',
        deadline: '2026-12-31',
        priority: 'P0',
        notes: 'Focus on quality',
        status: 'in-progress',
      },
    });
  });

  it('rejects pending status, unknown fields, missing required fields, and invalid values', () => {
    expect(
      validateCreateGoalBody({ period_id: PERIOD_ID, title: 'Goal', status: 'pending' }).ok
    ).toBe(false);
    expect(
      validateCreateGoalBody({ period_id: PERIOD_ID, title: 'Goal', status: null }).ok
    ).toBe(false);
    expect(validateCreateGoalBody({ title: 'Goal' }).ok).toBe(false);
    expect(validateCreateGoalBody({ period_id: PERIOD_ID }).ok).toBe(false);
    expect(validateCreateGoalBody({ period_id: null, title: 'Goal' }).ok).toBe(false);
    expect(validateCreateGoalBody({ period_id: PERIOD_ID, title: '   ' }).ok).toBe(false);
    expect(
      validateCreateGoalBody({ period_id: PERIOD_ID, title: 'Goal', deadline: '2026-02-30' }).ok
    ).toBe(false);
    expect(
      validateCreateGoalBody({ period_id: PERIOD_ID, title: 'Goal', priority: 'P3' }).ok
    ).toBe(false);
    expect(
      validateCreateGoalBody({ period_id: PERIOD_ID, title: 'Goal', notes: 'x'.repeat(10001) }).ok
    ).toBe(false);
    expect(
      validateCreateGoalBody({ period_id: PERIOD_ID, title: 'Goal', user_id: USER_ID }).ok
    ).toBe(false);
    expect(
      validateCreateGoalBody({ period_id: PERIOD_ID, title: 'Goal', id: GOAL_ID }).ok
    ).toBe(false);
  });
});

describe('validateUpdateGoalBody', () => {
  it('accepts partial updates and allows null for nullable fields', () => {
    const result = validateUpdateGoalBody({
      title: '  Updated  ',
      deadline: null,
      priority: null,
      notes: null,
      status: 'done',
    });

    expect(result).toEqual({
      ok: true,
      value: {
        title: 'Updated',
        deadline: null,
        priority: null,
        notes: null,
        status: 'done',
      },
    });
  });

  it('rejects empty patch, unknown fields, pending status, and null on required/status fields', () => {
    expect(validateUpdateGoalBody({}).ok).toBe(false);
    expect(validateUpdateGoalBody({ unknown: 1 }).ok).toBe(false);
    expect(validateUpdateGoalBody({ id: GOAL_ID }).ok).toBe(false);
    expect(validateUpdateGoalBody({ user_id: USER_ID }).ok).toBe(false);
    expect(validateUpdateGoalBody({ period_id: null }).ok).toBe(false);
    expect(validateUpdateGoalBody({ title: null }).ok).toBe(false);
    expect(validateUpdateGoalBody({ status: null }).ok).toBe(false);
    expect(validateUpdateGoalBody({ status: 'pending' }).ok).toBe(false);
  });
});

describe('goals service DB operations', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('listGoals filters by user_id and optional filters, strips user_id, and sorts deterministically', async () => {
    const { client, calls } = createFakeGoalsSupabase({
      listResult: {
        data: [
          {
            id: '00000000-0000-0000-0000-000000000003',
            user_id: USER_ID,
            period_id: PERIOD_ID,
            title: 'No deadline',
            deadline: null,
            priority: 'P0',
            notes: null,
            status: 'todo',
          },
          {
            id: '00000000-0000-0000-0000-000000000002',
            user_id: USER_ID,
            period_id: PERIOD_ID,
            title: 'P1 earlier',
            deadline: '2026-12-10',
            priority: 'P1',
            notes: 'note 2',
            status: 'in-progress',
          },
          {
            id: '00000000-0000-0000-0000-000000000001',
            user_id: USER_ID,
            period_id: PERIOD_ID,
            title: 'P0 earlier',
            deadline: '2026-12-10',
            priority: 'P0',
            notes: 'note 1',
            status: 'todo',
          },
        ],
        error: null,
      },
    });

    const result = await listGoals(client, USER_ID, {
      period_id: PERIOD_ID,
      status: ['todo', 'in-progress'],
    });

    expect(calls).toEqual([
      { method: 'from', args: ['goals'] },
      { method: 'select', args: [GOAL_SELECT_COLUMNS] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'eq', args: ['period_id', PERIOD_ID] },
      { method: 'in', args: ['status', ['todo', 'in-progress']] },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.goals.map((g) => g.title)).toEqual(['P0 earlier', 'P1 earlier', 'No deadline']);
      expect(result.goals[0]).not.toHaveProperty('user_id');
      expect(result.goals[0].notes).toBe('note 1');
    }
  });

  it('listGoals returns 500 without leaking DB errors', async () => {
    const { client } = createFakeGoalsSupabase({
      listResult: {
        data: null,
        error: new Error('select * from goals failed: SUPABASE_SERVICE_ROLE_KEY'),
      },
    });

    const result = await listGoals(client, USER_ID);
    expect(result).toEqual({ ok: false, status: 500 });
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/select|SUPABASE/);
  });

  it('getGoalById returns 404 for non-UUID without querying DB', async () => {
    const { client, calls } = createFakeGoalsSupabase({});
    const result = await getGoalById(client, USER_ID, 'not-a-uuid');

    expect(result).toEqual({ ok: false, status: 404 });
    expect(calls).toEqual([]);
  });

  it('getGoalById returns goal without user_id or 404 when missing', async () => {
    const found = createFakeGoalsSupabase({
      singleGoalResult: {
        data: {
          id: GOAL_ID,
          user_id: USER_ID,
          period_id: PERIOD_ID,
          title: 'Goal 1',
          deadline: '2026-12-20',
          priority: 'P1',
          notes: 'Details',
          status: 'todo',
        },
        error: null,
      },
    });

    const res1 = await getGoalById(found.client, USER_ID, GOAL_ID);
    expect(res1).toEqual({
      ok: true,
      goal: {
        id: GOAL_ID,
        period_id: PERIOD_ID,
        title: 'Goal 1',
        deadline: '2026-12-20',
        priority: 'P1',
        notes: 'Details',
        status: 'todo',
      },
    });
    expect(found.calls).toEqual([
      { method: 'from', args: ['goals'] },
      { method: 'select', args: [GOAL_SELECT_COLUMNS] },
      { method: 'eq', args: ['id', GOAL_ID] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'maybeSingle', args: [] },
    ]);

    const missing = createFakeGoalsSupabase({
      singleGoalResult: { data: null, error: null },
    });
    const res2 = await getGoalById(missing.client, USER_ID, GOAL_ID);
    expect(res2).toEqual({ ok: false, status: 404 });
  });

  it('createGoal verifies period ownership and inserts with user_id', async () => {
    const { client, calls } = createFakeGoalsSupabase({
      ownershipResult: { data: { id: PERIOD_ID }, error: null },
      insertResult: {
        data: {
          id: GOAL_ID,
          user_id: USER_ID,
          period_id: PERIOD_ID,
          title: 'Goal 1',
          deadline: null,
          priority: null,
          notes: 'My notes',
          status: 'todo',
        },
        error: null,
      },
    });

    const result = await createGoal(client, USER_ID, {
      period_id: PERIOD_ID,
      title: 'Goal 1',
      deadline: null,
      priority: null,
      notes: 'My notes',
      status: 'todo',
    });

    expect(result).toEqual({
      ok: true,
      goal: {
        id: GOAL_ID,
        period_id: PERIOD_ID,
        title: 'Goal 1',
        deadline: null,
        priority: null,
        notes: 'My notes',
        status: 'todo',
      },
    });
    expect(calls).toEqual([
      { method: 'from', args: ['periods'] },
      { method: 'select', args: ['id'] },
      { method: 'eq', args: ['id', PERIOD_ID] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'maybeSingle', args: [] },
      { method: 'from', args: ['goals'] },
      {
        method: 'insert',
        args: [
          {
            user_id: USER_ID,
            period_id: PERIOD_ID,
            title: 'Goal 1',
            deadline: null,
            priority: null,
            notes: 'My notes',
            status: 'todo',
          },
        ],
      },
      { method: 'select', args: [GOAL_SELECT_COLUMNS] },
      { method: 'single', args: [] },
    ]);
  });

  it('createGoal returns 400 when period_id is missing or owned by another user', async () => {
    const { client, calls } = createFakeGoalsSupabase({
      ownershipResult: { data: null, error: null },
    });

    const result = await createGoal(client, USER_ID, {
      period_id: PERIOD_ID,
      title: 'Goal 1',
      deadline: null,
      priority: null,
      notes: null,
      status: 'todo',
    });

    expect(result).toEqual({
      ok: false,
      status: 400,
      details: [{ field: 'period_id', message: 'period_id does not reference an owned period' }],
    });
    expect(calls.some((c) => c.method === 'insert')).toBe(false);
  });

  it('updateGoal checks period ownership when period_id is provided and updates owned goal', async () => {
    const { client, calls } = createFakeGoalsSupabase({
      ownershipResult: { data: { id: PERIOD_ID_2 }, error: null },
      updateResult: {
        data: {
          id: GOAL_ID,
          user_id: USER_ID,
          period_id: PERIOD_ID_2,
          title: 'Renamed',
          deadline: null,
          priority: 'P2',
          notes: null,
          status: 'done',
        },
        error: null,
      },
    });

    const result = await updateGoal(client, USER_ID, GOAL_ID, {
      period_id: PERIOD_ID_2,
      title: 'Renamed',
      deadline: null,
      status: 'done',
    });

    expect(result).toEqual({
      ok: true,
      goal: {
        id: GOAL_ID,
        period_id: PERIOD_ID_2,
        title: 'Renamed',
        deadline: null,
        priority: 'P2',
        notes: null,
        status: 'done',
      },
    });
    expect(calls).toEqual([
      { method: 'from', args: ['periods'] },
      { method: 'select', args: ['id'] },
      { method: 'eq', args: ['id', PERIOD_ID_2] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'maybeSingle', args: [] },
      { method: 'from', args: ['goals'] },
      {
        method: 'update',
        args: [
          {
            period_id: PERIOD_ID_2,
            title: 'Renamed',
            deadline: null,
            status: 'done',
          },
        ],
      },
      { method: 'eq', args: ['id', GOAL_ID] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'select', args: [GOAL_SELECT_COLUMNS] },
      { method: 'maybeSingle', args: [] },
    ]);
  });

  it('updateGoal returns 400 when updated period_id is not owned and 404 when goal is missing', async () => {
    const unownedPeriod = createFakeGoalsSupabase({
      ownershipResult: { data: null, error: null },
    });
    const res1 = await updateGoal(unownedPeriod.client, USER_ID, GOAL_ID, {
      period_id: PERIOD_ID_2,
    });
    expect(res1).toEqual({
      ok: false,
      status: 400,
      details: [{ field: 'period_id', message: 'period_id does not reference an owned period' }],
    });

    const missingGoal = createFakeGoalsSupabase({
      updateResult: { data: null, error: null },
    });
    const res2 = await updateGoal(missingGoal.client, USER_ID, GOAL_ID, { title: 'Updated' });
    expect(res2).toEqual({ ok: false, status: 404 });
    expect(missingGoal.calls.some((c) => c.args[0] === 'periods')).toBe(false);
  });

  it('deleteGoal returns 404 for non-UUID without calling RPC', async () => {
    const { client, calls } = createFakeGoalsSupabase({});
    const result = await deleteGoal(client, USER_ID, 'bad-id', TOKEN_ID);

    expect(result).toEqual({ ok: false, status: 404 });
    expect(calls).toEqual([]);
  });

  it('deleteGoal calls delete_planning_record RPC and maps deleted / not_found / error', async () => {
    const deleted = createFakeGoalsSupabase({
      rpcResult: {
        data: { status: 'deleted', id: GOAL_ID, archive_id: ARCHIVE_ID },
        error: null,
      },
    });
    const res1 = await deleteGoal(deleted.client, USER_ID, GOAL_ID, TOKEN_ID);
    expect(res1).toEqual({ ok: true, deleted: { id: GOAL_ID, archive_id: ARCHIVE_ID } });
    expect(deleted.calls).toEqual([
      {
        method: 'rpc',
        args: [
          'delete_planning_record',
          {
            p_table_name: 'goals',
            p_record_id: GOAL_ID,
            p_user_id: USER_ID,
            p_token_id: TOKEN_ID,
          },
        ],
      },
    ]);

    const notFound = createFakeGoalsSupabase({
      rpcResult: { data: { status: 'not_found' }, error: null },
    });
    expect(await deleteGoal(notFound.client, USER_ID, GOAL_ID, null)).toEqual({
      ok: false,
      status: 404,
    });

    const rpcError = createFakeGoalsSupabase({
      rpcResult: { data: null, error: new Error('RPC failed on goals') },
    });
    expect(await deleteGoal(rpcError.client, USER_ID, GOAL_ID, TOKEN_ID)).toEqual({
      ok: false,
      status: 500,
    });
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/RPC failed on goals/);
  });
});
