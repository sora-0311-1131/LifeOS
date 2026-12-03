import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NON_GOAL_SELECT_COLUMNS,
  compareNonGoals,
  createNonGoal,
  deleteNonGoal,
  getNonGoalById,
  listNonGoals,
  updateNonGoal,
  validateCreateNonGoalPayload,
  validateListNonGoalsQuery,
  validateUpdateNonGoalPayload,
} from '../non-goals-service';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const TOKEN_ID = '22222222-2222-2222-2222-222222222222';
const PERIOD_ID = '33333333-3333-3333-3333-333333333333';
const PERIOD_ID_2 = '44444444-4444-4444-4444-444444444444';
const NON_GOAL_ID = '55555555-5555-5555-5555-555555555555';

interface Call {
  method: string;
  args: unknown[];
}

interface QueryResult {
  data: unknown;
  error: unknown;
}

function fakeSupabase(options: {
  fromResults?: Record<string, QueryResult[]>;
  rpcResult?: QueryResult;
}) {
  const calls: Call[] = [];
  const queues = new Map<string, QueryResult[]>(
    Object.entries(options.fromResults ?? {}).map(([k, v]) => [k, [...v]])
  );

  const client = {
    from: (table: string) => {
      calls.push({ method: 'from', args: [table] });
      const next = () => queues.get(table)?.shift() ?? { data: null, error: null };
      const builder = {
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
        single: async () => {
          calls.push({ method: 'single', args: [] });
          return next();
        },
        maybeSingle: async () => {
          calls.push({ method: 'maybeSingle', args: [] });
          return next();
        },
        then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
          Promise.resolve(next()).then(resolve, reject),
      };
      return builder;
    },
    rpc: async (fn: string, params: unknown) => {
      calls.push({ method: 'rpc', args: [fn, params] });
      return options.rpcResult ?? { data: null, error: null };
    },
  };

  return { client: client as unknown as SupabaseClient, calls };
}

describe('non-goals validation helpers', () => {
  it('validates list query params (allows empty or valid period_id, rejects unknown/invalid)', () => {
    expect(validateListNonGoalsQuery(new URLSearchParams())).toEqual({ ok: true, value: {} });
    expect(validateListNonGoalsQuery(new URLSearchParams(`period_id=${PERIOD_ID}`))).toEqual({
      ok: true,
      value: { period_id: PERIOD_ID },
    });
    expect(validateListNonGoalsQuery(new URLSearchParams('period_id=not-uuid')).ok).toBe(false);
    expect(validateListNonGoalsQuery(new URLSearchParams('period_id=')).ok).toBe(false);
    expect(validateListNonGoalsQuery(new URLSearchParams('unknown=1')).ok).toBe(false);
    expect(
      validateListNonGoalsQuery(new URLSearchParams(`period_id=${PERIOD_ID}&period_id=${PERIOD_ID_2}`))
        .ok
    ).toBe(false);
  });

  it('validates create payload rules', () => {
    expect(
      validateCreateNonGoalPayload({
        period_id: PERIOD_ID,
        title: '  Avoid multitasking  ',
      })
    ).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        title: 'Avoid multitasking',
        notes: null,
      },
    });

    expect(
      validateCreateNonGoalPayload({
        period_id: PERIOD_ID,
        title: 'No late caffeine',
        notes: 'After 2pm',
      })
    ).toEqual({
      ok: true,
      value: {
        period_id: PERIOD_ID,
        title: 'No late caffeine',
        notes: 'After 2pm',
      },
    });

    expect(validateCreateNonGoalPayload({ title: 'Missing period' }).ok).toBe(false);
    expect(validateCreateNonGoalPayload({ period_id: PERIOD_ID }).ok).toBe(false);
    expect(
      validateCreateNonGoalPayload({ period_id: PERIOD_ID, title: '   ' }).ok
    ).toBe(false);
    expect(
      validateCreateNonGoalPayload({
        period_id: PERIOD_ID,
        title: 'Valid',
        user_id: USER_ID,
      }).ok
    ).toBe(false);
    expect(
      validateCreateNonGoalPayload({
        period_id: PERIOD_ID,
        title: 'Valid',
        id: NON_GOAL_ID,
      }).ok
    ).toBe(false);
    expect(
      validateCreateNonGoalPayload({
        period_id: PERIOD_ID,
        title: 'Valid',
        created_at: '2026-12-01T00:00:00Z',
      }).ok
    ).toBe(false);
  });

  it('validates update payload rules', () => {
    expect(validateUpdateNonGoalPayload({}).ok).toBe(false);
    expect(validateUpdateNonGoalPayload({ title: null }).ok).toBe(false);
    expect(validateUpdateNonGoalPayload({ period_id: null }).ok).toBe(false);
    expect(validateUpdateNonGoalPayload({ notes: null })).toEqual({
      ok: true,
      value: { notes: null },
    });
    expect(validateUpdateNonGoalPayload({ title: '  Updated  ', period_id: PERIOD_ID_2 })).toEqual({
      ok: true,
      value: { title: 'Updated', period_id: PERIOD_ID_2 },
    });
    expect(validateUpdateNonGoalPayload({ title: 'x', extra: 1 }).ok).toBe(false);
  });
});

describe('non-goals service operations', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('lists non-goals with explicit columns, user_id filter, optional period_id, and title->id sort', async () => {
    const { client, calls } = fakeSupabase({
      fromResults: {
        non_goals: [
          {
            data: [
              { id: 'b', period_id: PERIOD_ID, title: 'Beta', notes: null, user_id: USER_ID },
              { id: 'c', period_id: PERIOD_ID, title: 'Alpha', notes: 'n', user_id: USER_ID },
              { id: 'a', period_id: PERIOD_ID, title: 'Alpha', notes: null, user_id: USER_ID },
            ],
            error: null,
          },
        ],
      },
    });

    const result = await listNonGoals(client, USER_ID, { period_id: PERIOD_ID });

    expect(result).toEqual({
      ok: true,
      nonGoals: [
        { id: 'a', period_id: PERIOD_ID, title: 'Alpha', notes: null },
        { id: 'c', period_id: PERIOD_ID, title: 'Alpha', notes: 'n' },
        { id: 'b', period_id: PERIOD_ID, title: 'Beta', notes: null },
      ],
    });
    expect(JSON.stringify(result)).not.toContain('user_id');
    expect(NON_GOAL_SELECT_COLUMNS).toBe('id, period_id, title, notes');
    expect(calls).toEqual([
      { method: 'from', args: ['non_goals'] },
      { method: 'select', args: ['id, period_id, title, notes'] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'eq', args: ['period_id', PERIOD_ID] },
    ]);
  });

  it('compareNonGoals sorts deterministically by ja title then id asc', () => {
    const sorted = [
      { id: '2', period_id: PERIOD_ID, title: 'B', notes: null },
      { id: '3', period_id: PERIOD_ID, title: 'A', notes: null },
      { id: '1', period_id: PERIOD_ID, title: 'A', notes: null },
    ].sort(compareNonGoals);
    expect(sorted.map((x) => x.id)).toEqual(['1', '3', '2']);
  });

  it('getNonGoalById short-circuits non-UUID ids without DB query and strips user_id', async () => {
    const { client: badClient, calls: badCalls } = fakeSupabase({});
    expect(await getNonGoalById(badClient, USER_ID, 'not-uuid')).toEqual({
      ok: true,
      status: 'not_found',
    });
    expect(badCalls).toEqual([]);

    const { client, calls } = fakeSupabase({
      fromResults: {
        non_goals: [
          {
            data: {
              id: NON_GOAL_ID,
              period_id: PERIOD_ID,
              title: 'Focus',
              notes: 'Keep it simple',
              user_id: USER_ID,
            },
            error: null,
          },
        ],
      },
    });
    const res = await getNonGoalById(client, USER_ID, NON_GOAL_ID);
    expect(res).toEqual({
      ok: true,
      status: 'found',
      nonGoal: { id: NON_GOAL_ID, period_id: PERIOD_ID, title: 'Focus', notes: 'Keep it simple' },
    });
    expect(calls).toContainEqual({ method: 'eq', args: ['user_id', USER_ID] });
    expect(JSON.stringify(res)).not.toContain('user_id');
  });

  it('createNonGoal checks period ownership and rejects missing/other-user period with 400', async () => {
    const { client, calls } = fakeSupabase({
      fromResults: {
        periods: [{ data: null, error: null }],
      },
    });

    const result = await createNonGoal(client, USER_ID, {
      period_id: PERIOD_ID,
      title: 'No side quests',
      notes: null,
    });

    expect(result).toEqual({
      ok: false,
      status: 400,
      details: [{ field: 'period_id', message: 'Referenced period does not exist' }],
    });
    expect(calls).toEqual([
      { method: 'from', args: ['periods'] },
      { method: 'select', args: ['id'] },
      { method: 'eq', args: ['id', PERIOD_ID] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'maybeSingle', args: [] },
    ]);
  });

  it('createNonGoal inserts with user_id when period is owned', async () => {
    const { client, calls } = fakeSupabase({
      fromResults: {
        periods: [{ data: { id: PERIOD_ID }, error: null }],
        non_goals: [
          {
            data: { id: NON_GOAL_ID, period_id: PERIOD_ID, title: 'No side quests', notes: 'n' },
            error: null,
          },
        ],
      },
    });

    const result = await createNonGoal(client, USER_ID, {
      period_id: PERIOD_ID,
      title: 'No side quests',
      notes: 'n',
    });

    expect(result).toEqual({
      ok: true,
      nonGoal: { id: NON_GOAL_ID, period_id: PERIOD_ID, title: 'No side quests', notes: 'n' },
    });
    expect(calls).toContainEqual({
      method: 'insert',
      args: [{ user_id: USER_ID, period_id: PERIOD_ID, title: 'No side quests', notes: 'n' }],
    });
  });

  it('updateNonGoal verifies period_id ownership when changing period_id and filters by user_id', async () => {
    const { client: failClient } = fakeSupabase({
      fromResults: {
        periods: [{ data: null, error: null }],
      },
    });
    const unowned = await updateNonGoal(failClient, USER_ID, NON_GOAL_ID, {
      period_id: PERIOD_ID_2,
    });
    expect(unowned).toEqual({
      ok: false,
      status: 400,
      details: [{ field: 'period_id', message: 'Referenced period does not exist' }],
    });

    const { client, calls } = fakeSupabase({
      fromResults: {
        periods: [{ data: { id: PERIOD_ID_2 }, error: null }],
        non_goals: [
          {
            data: { id: NON_GOAL_ID, period_id: PERIOD_ID_2, title: 'Updated', notes: null },
            error: null,
          },
        ],
      },
    });
    const updated = await updateNonGoal(client, USER_ID, NON_GOAL_ID, {
      period_id: PERIOD_ID_2,
      notes: null,
    });
    expect(updated).toEqual({
      ok: true,
      status: 'updated',
      nonGoal: { id: NON_GOAL_ID, period_id: PERIOD_ID_2, title: 'Updated', notes: null },
    });
    expect(calls).toContainEqual({
      method: 'update',
      args: [{ period_id: PERIOD_ID_2, notes: null }],
    });
    expect(calls).toContainEqual({ method: 'eq', args: ['id', NON_GOAL_ID] });
    expect(calls).toContainEqual({ method: 'eq', args: ['user_id', USER_ID] });
  });

  it('deleteNonGoal calls delete_planning_record with non_goals and handles deleted/not_found/error', async () => {
    const { client, calls } = fakeSupabase({
      rpcResult: {
        data: { status: 'deleted', id: NON_GOAL_ID, archive_id: 'arch-1' },
        error: null,
      },
    });
    expect(await deleteNonGoal(client, USER_ID, NON_GOAL_ID, TOKEN_ID)).toEqual({
      ok: true,
      status: 'deleted',
      deleted: { id: NON_GOAL_ID, archive_id: 'arch-1' },
    });
    expect(calls).toEqual([
      {
        method: 'rpc',
        args: [
          'delete_planning_record',
          {
            p_table_name: 'non_goals',
            p_record_id: NON_GOAL_ID,
            p_user_id: USER_ID,
            p_token_id: TOKEN_ID,
          },
        ],
      },
    ]);

    const { client: notFoundClient } = fakeSupabase({
      rpcResult: { data: { status: 'not_found' }, error: null },
    });
    expect(await deleteNonGoal(notFoundClient, USER_ID, NON_GOAL_ID, null)).toEqual({
      ok: true,
      status: 'not_found',
    });

    const { client: errClient } = fakeSupabase({
      rpcResult: { data: null, error: { message: 'db error detail' } },
    });
    const errRes = await deleteNonGoal(errClient, USER_ID, NON_GOAL_ID, null);
    expect(errRes).toEqual({ ok: false, internalError: true });
    expect(JSON.stringify(errRes)).not.toContain('db error detail');
  });
});
