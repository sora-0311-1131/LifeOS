import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PERIOD_SELECT_COLUMNS,
  createPeriod,
  deletePeriod,
  getPeriodById,
  listPeriods,
  parseCreatePeriodInput,
  parseUpdatePeriodInput,
  updatePeriod,
} from '../periods-service';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const PERIOD_ID = '22222222-2222-2222-2222-222222222222';
const ARCHIVE_ID = '33333333-3333-3333-3333-333333333333';
const TOKEN_ID = '44444444-4444-4444-4444-444444444444';

interface Call {
  method: string;
  args: unknown[];
}

interface QueryResult {
  data: unknown;
  error: unknown;
}

function makeSupabaseMock(options: {
  selectResult?: QueryResult;
  selectQueue?: QueryResult[];
  insertResult?: QueryResult;
  updateResult?: QueryResult;
  rpcResult?: QueryResult;
}) {
  const calls: Call[] = [];
  const selectQueue = [...(options.selectQueue ?? [])];

  const nextSelectResult = (): QueryResult => {
    if (selectQueue.length > 0) {
      return selectQueue.shift()!;
    }
    return options.selectResult ?? { data: null, error: null };
  };

  const makeQueryBuilder = (mode: 'select' | 'insert' | 'update') => {
    const resolveResult = () => {
      if (mode === 'insert') return options.insertResult ?? { data: null, error: null };
      if (mode === 'update') return options.updateResult ?? { data: null, error: null };
      return nextSelectResult();
    };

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
        return resolveResult();
      },
      single: async () => {
        calls.push({ method: 'single', args: [] });
        return resolveResult();
      },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(resolveResult()).then(resolve, reject),
    };

    return builder;
  };

  const client = {
    from: (table: string) => {
      calls.push({ method: 'from', args: [table] });
      return {
        select: (...args: unknown[]) => {
          calls.push({ method: 'select', args });
          return makeQueryBuilder('select');
        },
        insert: (...args: unknown[]) => {
          calls.push({ method: 'insert', args });
          return makeQueryBuilder('insert');
        },
        update: (...args: unknown[]) => {
          calls.push({ method: 'update', args });
          return makeQueryBuilder('update');
        },
      };
    },
    rpc: async (fn: string, params: unknown) => {
      calls.push({ method: 'rpc', args: [fn, params] });
      return options.rpcResult ?? { data: null, error: null };
    },
  };

  return { client: client as unknown as SupabaseClient, calls };
}

let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  consoleError.mockRestore();
});

describe('parseCreatePeriodInput', () => {
  it('accepts valid required fields, trims name, and defaults omitted notes to null', () => {
    const res = parseCreatePeriodInput({
      name: '  2026 Winter  ',
      start_date: '2026-12-01',
      end_date: '2026-12-31',
    });

    expect(res).toEqual({
      ok: true,
      value: {
        name: '2026 Winter',
        start_date: '2026-12-01',
        end_date: '2026-12-31',
        notes: null,
      },
    });
  });

  it('accepts equal start_date and end_date and explicit notes', () => {
    const res = parseCreatePeriodInput({
      name: 'Sprint',
      start_date: '2026-12-01',
      end_date: '2026-12-01',
      notes: 'Focus week',
    });

    expect(res).toEqual({
      ok: true,
      value: {
        name: 'Sprint',
        start_date: '2026-12-01',
        end_date: '2026-12-01',
        notes: 'Focus week',
      },
    });
  });

  it('rejects missing required fields and null values', () => {
    const res = parseCreatePeriodInput({ name: null });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.details.map((d) => d.field)).toEqual(['name', 'start_date', 'end_date']);
    }
  });

  it('rejects start_date > end_date', () => {
    const res = parseCreatePeriodInput({
      name: 'Q1',
      start_date: '2026-04-01',
      end_date: '2026-03-31',
    });

    expect(res).toEqual({
      ok: false,
      details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
    });
  });

  it('rejects unknown and system-managed fields', () => {
    const parsed = JSON.parse(
      '{"name":"Q1","start_date":"2026-01-01","end_date":"2026-03-31","id":"1","user_id":"2","extra":true,"__proto__":{}}'
    );
    const res = parseCreatePeriodInput(parsed);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.details.map((d) => d.field)).toEqual(['id', 'user_id', 'extra', '__proto__']);
    }
  });
});

describe('parseUpdatePeriodInput', () => {
  it('rejects empty {} PATCH body', () => {
    const res = parseUpdatePeriodInput({});
    expect(res).toEqual({
      ok: false,
      details: [{ field: 'body', message: 'At least one updatable field is required' }],
    });
  });

  it('allows partial updates and nullable notes', () => {
    expect(parseUpdatePeriodInput({ name: '  Renamed  ' })).toEqual({
      ok: true,
      value: { name: 'Renamed' },
    });
    expect(parseUpdatePeriodInput({ notes: null })).toEqual({
      ok: true,
      value: { notes: null },
    });
    expect(parseUpdatePeriodInput({ start_date: '2026-01-01' })).toEqual({
      ok: true,
      value: { start_date: '2026-01-01' },
    });
  });

  it('rejects null for required fields name, start_date, end_date', () => {
    const res = parseUpdatePeriodInput({ name: null, start_date: null, end_date: null });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.details.map((d) => d.field)).toEqual(['name', 'start_date', 'end_date']);
    }
  });

  it('rejects start_date > end_date when both are provided', () => {
    const res = parseUpdatePeriodInput({
      start_date: '2026-05-01',
      end_date: '2026-04-30',
    });

    expect(res).toEqual({
      ok: false,
      details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
    });
  });

  it('rejects unknown fields', () => {
    const res = parseUpdatePeriodInput({ name: 'Q1', user_id: USER_ID });
    expect(res).toEqual({
      ok: false,
      details: [{ field: 'user_id', message: 'Unknown field' }],
    });
  });
});

describe('listPeriods', () => {
  it('selects explicit columns (excluding user_id), filters by user_id, and sorts by start_date desc', async () => {
    const { client, calls } = makeSupabaseMock({
      selectResult: {
        data: [
          {
            id: 'b',
            name: 'Older B',
            start_date: '2026-01-01',
            end_date: '2026-03-31',
            notes: null,
            user_id: USER_ID,
          },
          {
            id: 'c',
            name: 'Newer',
            start_date: '2026-06-01',
            end_date: '2026-08-31',
            notes: 'Summer',
            user_id: USER_ID,
          },
          {
            id: 'a',
            name: 'Older A',
            start_date: '2026-01-01',
            end_date: '2026-02-28',
            notes: undefined,
          },
        ],
        error: null,
      },
    });

    const res = await listPeriods(client, USER_ID);

    expect(PERIOD_SELECT_COLUMNS).toBe('id, name, start_date, end_date, notes');
    expect(calls).toEqual([
      { method: 'from', args: ['periods'] },
      { method: 'select', args: [PERIOD_SELECT_COLUMNS] },
      { method: 'eq', args: ['user_id', USER_ID] },
    ]);
    expect(res).toEqual({
      ok: true,
      periods: [
        { id: 'c', name: 'Newer', start_date: '2026-06-01', end_date: '2026-08-31', notes: 'Summer' },
        { id: 'a', name: 'Older A', start_date: '2026-01-01', end_date: '2026-02-28', notes: null },
        { id: 'b', name: 'Older B', start_date: '2026-01-01', end_date: '2026-03-31', notes: null },
      ],
    });
    expect(JSON.stringify(res)).not.toContain('user_id');
  });

  it('returns internal error without DB details when query fails', async () => {
    const { client } = makeSupabaseMock({
      selectResult: {
        data: null,
        error: { message: 'relation "periods" permission denied', code: '42501' },
      },
    });

    const res = await listPeriods(client, USER_ID);

    expect(res).toEqual({ ok: false, kind: 'internal' });
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/permission denied|42501/);
  });
});

describe('getPeriodById', () => {
  it('returns not_found without querying DB when id is not a valid UUID', async () => {
    const { client, calls } = makeSupabaseMock({});

    expect(await getPeriodById(client, USER_ID, 'not-a-uuid')).toEqual({
      ok: false,
      kind: 'not_found',
    });
    expect(calls).toEqual([]);
  });

  it('filters by id and user_id and returns period without user_id', async () => {
    const { client, calls } = makeSupabaseMock({
      selectResult: {
        data: {
          id: PERIOD_ID,
          name: 'Q1',
          start_date: '2026-01-01',
          end_date: '2026-03-31',
          notes: null,
          user_id: USER_ID,
        },
        error: null,
      },
    });

    const res = await getPeriodById(client, USER_ID, PERIOD_ID);

    expect(calls).toEqual([
      { method: 'from', args: ['periods'] },
      { method: 'select', args: [PERIOD_SELECT_COLUMNS] },
      { method: 'eq', args: ['id', PERIOD_ID] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'maybeSingle', args: [] },
    ]);
    expect(res).toEqual({
      ok: true,
      period: {
        id: PERIOD_ID,
        name: 'Q1',
        start_date: '2026-01-01',
        end_date: '2026-03-31',
        notes: null,
      },
    });
    expect(JSON.stringify(res)).not.toContain('user_id');
  });

  it('returns not_found when period is missing or owned by another user', async () => {
    const { client } = makeSupabaseMock({ selectResult: { data: null, error: null } });

    expect(await getPeriodById(client, USER_ID, PERIOD_ID)).toEqual({
      ok: false,
      kind: 'not_found',
    });
  });
});

describe('createPeriod', () => {
  it('inserts with user_id from auth and returns created period without user_id', async () => {
    const { client, calls } = makeSupabaseMock({
      insertResult: {
        data: {
          id: PERIOD_ID,
          name: 'Q1',
          start_date: '2026-01-01',
          end_date: '2026-03-31',
          notes: 'Goals',
          user_id: USER_ID,
        },
        error: null,
      },
    });

    const res = await createPeriod(client, USER_ID, {
      name: 'Q1',
      start_date: '2026-01-01',
      end_date: '2026-03-31',
      notes: 'Goals',
    });

    expect(calls).toEqual([
      { method: 'from', args: ['periods'] },
      {
        method: 'insert',
        args: [
          {
            user_id: USER_ID,
            name: 'Q1',
            start_date: '2026-01-01',
            end_date: '2026-03-31',
            notes: 'Goals',
          },
        ],
      },
      { method: 'select', args: [PERIOD_SELECT_COLUMNS] },
      { method: 'single', args: [] },
    ]);
    expect(res).toEqual({
      ok: true,
      period: {
        id: PERIOD_ID,
        name: 'Q1',
        start_date: '2026-01-01',
        end_date: '2026-03-31',
        notes: 'Goals',
      },
    });
  });

  it('returns internal error on DB insert failure', async () => {
    const { client } = makeSupabaseMock({
      insertResult: { data: null, error: { message: 'insert failed', code: '42501' } },
    });

    expect(
      await createPeriod(client, USER_ID, {
        name: 'Q1',
        start_date: '2026-01-01',
        end_date: '2026-03-31',
        notes: null,
      })
    ).toEqual({ ok: false, kind: 'internal' });
  });
});

describe('updatePeriod', () => {
  it('returns not_found without DB query when id is invalid UUID', async () => {
    const { client, calls } = makeSupabaseMock({});
    expect(await updatePeriod(client, USER_ID, 'bad', { name: 'X' })).toEqual({
      ok: false,
      kind: 'not_found',
    });
    expect(calls).toEqual([]);
  });

  it('updates non-date fields directly with id and user_id filters', async () => {
    const { client, calls } = makeSupabaseMock({
      updateResult: {
        data: {
          id: PERIOD_ID,
          name: 'Updated',
          start_date: '2026-01-01',
          end_date: '2026-03-31',
          notes: null,
        },
        error: null,
      },
    });

    const res = await updatePeriod(client, USER_ID, PERIOD_ID, { name: 'Updated', notes: null });

    expect(calls).toEqual([
      { method: 'from', args: ['periods'] },
      { method: 'update', args: [{ name: 'Updated', notes: null }] },
      { method: 'eq', args: ['id', PERIOD_ID] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'select', args: [PERIOD_SELECT_COLUMNS] },
      { method: 'maybeSingle', args: [] },
    ]);
    expect(res).toEqual({
      ok: true,
      period: {
        id: PERIOD_ID,
        name: 'Updated',
        start_date: '2026-01-01',
        end_date: '2026-03-31',
        notes: null,
      },
    });
  });

  it('fetches existing period and rejects single start_date update exceeding existing end_date before updating', async () => {
    const { client, calls } = makeSupabaseMock({
      selectResult: {
        data: {
          id: PERIOD_ID,
          name: 'Q1',
          start_date: '2026-01-01',
          end_date: '2026-03-31',
          notes: null,
        },
        error: null,
      },
    });

    const res = await updatePeriod(client, USER_ID, PERIOD_ID, { start_date: '2026-04-01' });

    expect(res).toEqual({
      ok: false,
      kind: 'validation',
      details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
    });
    expect(calls.some((c) => c.method === 'update')).toBe(false);
  });

  it('fetches existing period and rejects single end_date update preceding existing start_date before updating', async () => {
    const { client, calls } = makeSupabaseMock({
      selectResult: {
        data: {
          id: PERIOD_ID,
          name: 'Q1',
          start_date: '2026-01-15',
          end_date: '2026-03-31',
          notes: null,
        },
        error: null,
      },
    });

    const res = await updatePeriod(client, USER_ID, PERIOD_ID, { end_date: '2026-01-14' });

    expect(res).toEqual({
      ok: false,
      kind: 'validation',
      details: [{ field: 'end_date', message: 'Start date must be on or before end date' }],
    });
    expect(calls.some((c) => c.method === 'update')).toBe(false);
  });

  it('returns not_found when fetching existing period for date update finds nothing', async () => {
    const { client, calls } = makeSupabaseMock({
      selectResult: { data: null, error: null },
    });

    const res = await updatePeriod(client, USER_ID, PERIOD_ID, { start_date: '2026-01-10' });

    expect(res).toEqual({ ok: false, kind: 'not_found' });
    expect(calls.some((c) => c.method === 'update')).toBe(false);
  });

  it('updates when single date update keeps start_date <= end_date', async () => {
    const { client, calls } = makeSupabaseMock({
      selectResult: {
        data: {
          id: PERIOD_ID,
          name: 'Q1',
          start_date: '2026-01-01',
          end_date: '2026-03-31',
          notes: null,
        },
        error: null,
      },
      updateResult: {
        data: {
          id: PERIOD_ID,
          name: 'Q1',
          start_date: '2026-03-31',
          end_date: '2026-03-31',
          notes: null,
        },
        error: null,
      },
    });

    const res = await updatePeriod(client, USER_ID, PERIOD_ID, { start_date: '2026-03-31' });

    expect(res).toEqual({
      ok: true,
      period: {
        id: PERIOD_ID,
        name: 'Q1',
        start_date: '2026-03-31',
        end_date: '2026-03-31',
        notes: null,
      },
    });
    expect(calls.some((c) => c.method === 'update')).toBe(true);
  });
});

describe('deletePeriod', () => {
  it('returns not_found without calling RPC when id is not a valid UUID', async () => {
    const { client, calls } = makeSupabaseMock({});

    expect(await deletePeriod(client, USER_ID, 'bad', TOKEN_ID)).toEqual({
      ok: false,
      kind: 'not_found',
    });
    expect(calls).toEqual([]);
  });

  it('calls delete_planning_record RPC and returns deleted ids', async () => {
    const { client, calls } = makeSupabaseMock({
      rpcResult: {
        data: { status: 'deleted', id: PERIOD_ID, archive_id: ARCHIVE_ID },
        error: null,
      },
    });

    const res = await deletePeriod(client, USER_ID, PERIOD_ID, TOKEN_ID);

    expect(calls).toEqual([
      {
        method: 'rpc',
        args: [
          'delete_planning_record',
          {
            p_table_name: 'periods',
            p_record_id: PERIOD_ID,
            p_user_id: USER_ID,
            p_token_id: TOKEN_ID,
          },
        ],
      },
    ]);
    expect(res).toEqual({
      ok: true,
      deleted: { id: PERIOD_ID, archive_id: ARCHIVE_ID },
    });
  });

  it('maps RPC not_found status to not_found', async () => {
    const { client } = makeSupabaseMock({
      rpcResult: { data: { status: 'not_found' }, error: null },
    });

    expect(await deletePeriod(client, USER_ID, PERIOD_ID, null)).toEqual({
      ok: false,
      kind: 'not_found',
    });
  });

  it('maps RPC conflict status to conflict with child counts', async () => {
    const children = { goals: 1, non_goals: 0, projects: 3, tasks: 5 };
    const { client } = makeSupabaseMock({
      rpcResult: { data: { status: 'conflict', children }, error: null },
    });

    expect(await deletePeriod(client, USER_ID, PERIOD_ID, TOKEN_ID)).toEqual({
      ok: false,
      kind: 'conflict',
      children,
    });
  });

  it('maps unexpected 23503 FK error to conflict and generic RPC errors to internal', async () => {
    const fkMock = makeSupabaseMock({
      rpcResult: { data: null, error: { code: '23503', message: 'violates fk constraint' } },
    });
    expect(await deletePeriod(fkMock.client, USER_ID, PERIOD_ID, TOKEN_ID)).toEqual({
      ok: false,
      kind: 'conflict',
    });

    const errMock = makeSupabaseMock({
      rpcResult: { data: null, error: { code: '42501', message: 'permission denied' } },
    });
    expect(await deletePeriod(errMock.client, USER_ID, PERIOD_ID, TOKEN_ID)).toEqual({
      ok: false,
      kind: 'internal',
    });
    expect(JSON.stringify(consoleError.mock.calls)).not.toMatch(/violates fk|permission denied/);
  });
});
