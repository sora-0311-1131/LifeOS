import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EVENT_SELECT_COLUMNS,
  createEvent,
  deleteEvent,
  getEventById,
  listEvents,
  updateEvent,
  validateCreateEventPayload,
  validateListEventsQuery,
  validateUpdateEventPayload,
} from '../events-service';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const TOKEN_ID = '22222222-2222-2222-2222-222222222222';
const EVENT_ID = '66666666-6666-6666-6666-666666666666';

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
        gte: (...args: unknown[]) => {
          calls.push({ method: 'gte', args });
          return builder;
        },
        lte: (...args: unknown[]) => {
          calls.push({ method: 'lte', args });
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

describe('events validation helpers', () => {
  it('validates list query params including from <= to range check', () => {
    expect(validateListEventsQuery(new URLSearchParams())).toEqual({ ok: true, value: {} });
    expect(validateListEventsQuery(new URLSearchParams('from=2026-12-01'))).toEqual({
      ok: true,
      value: { from: '2026-12-01' },
    });
    expect(validateListEventsQuery(new URLSearchParams('to=2026-12-31'))).toEqual({
      ok: true,
      value: { to: '2026-12-31' },
    });
    expect(
      validateListEventsQuery(new URLSearchParams('from=2026-12-10&to=2026-12-10'))
    ).toEqual({
      ok: true,
      value: { from: '2026-12-10', to: '2026-12-10' },
    });

    const inverted = validateListEventsQuery(
      new URLSearchParams('from=2026-12-20&to=2026-12-10')
    );
    expect(inverted).toEqual({
      ok: false,
      details: [{ field: 'to', message: 'Start date must be on or before end date' }],
    });

    expect(validateListEventsQuery(new URLSearchParams('from=2026-02-30')).ok).toBe(false);
    expect(validateListEventsQuery(new URLSearchParams('to=invalid')).ok).toBe(false);
    expect(validateListEventsQuery(new URLSearchParams('period_id=123')).ok).toBe(false);
  });

  it('validates create payload rules', () => {
    expect(
      validateCreateEventPayload({
        title: '  Demo Day  ',
        date: '2026-12-15',
      })
    ).toEqual({
      ok: true,
      value: {
        title: 'Demo Day',
        date: '2026-12-15',
        notes: null,
      },
    });

    expect(validateCreateEventPayload({ title: 'No date' }).ok).toBe(false);
    expect(validateCreateEventPayload({ date: '2026-12-15' }).ok).toBe(false);
    expect(validateCreateEventPayload({ title: 'Bad date', date: '2026-13-01' }).ok).toBe(false);
    expect(
      validateCreateEventPayload({ title: 'x', date: '2026-12-15', updated_at: '2026-12-15T00:00:00Z' })
        .ok
    ).toBe(false);
    expect(
      validateCreateEventPayload({ title: 'x', date: '2026-12-15', user_id: USER_ID }).ok
    ).toBe(false);
  });

  it('validates update payload rules (title/date non-nullable, notes nullable, non-empty)', () => {
    expect(validateUpdateEventPayload({}).ok).toBe(false);
    expect(validateUpdateEventPayload({ title: null }).ok).toBe(false);
    expect(validateUpdateEventPayload({ date: null }).ok).toBe(false);
    expect(validateUpdateEventPayload({ notes: null })).toEqual({
      ok: true,
      value: { notes: null },
    });
    expect(validateUpdateEventPayload({ title: '  New  ', date: '2026-12-20' })).toEqual({
      ok: true,
      value: { title: 'New', date: '2026-12-20' },
    });
    expect(
      validateUpdateEventPayload({ title: 'x', updated_at: '2026-12-01T00:00:00Z' }).ok
    ).toBe(false);
  });
});

describe('events service operations', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
    vi.useRealTimers();
  });

  it('lists events with explicit columns, user_id filter, gte/lte range, and date asc sort', async () => {
    const { client, calls } = fakeSupabase({
      fromResults: {
        events: [
          {
            data: [
              {
                id: 'b',
                title: 'Later',
                date: '2026-12-20',
                notes: null,
                created_at: '2026-12-01T00:00:00Z',
                updated_at: '2026-12-01T00:00:00Z',
                user_id: USER_ID,
              },
              {
                id: 'c',
                title: 'Same day B',
                date: '2026-12-05',
                notes: 'hi',
                created_at: '2026-12-01T00:00:00Z',
                updated_at: '2026-12-01T00:00:00Z',
                user_id: USER_ID,
              },
              {
                id: 'a',
                title: 'Same day A',
                date: '2026-12-05',
                notes: null,
                created_at: '2026-12-01T00:00:00Z',
                updated_at: '2026-12-01T00:00:00Z',
                user_id: USER_ID,
              },
            ],
            error: null,
          },
        ],
      },
    });

    const result = await listEvents(client, USER_ID, {
      from: '2026-12-01',
      to: '2026-12-31',
    });

    expect(result.ok && result.events.map((e) => e.id)).toEqual(['a', 'c', 'b']);
    expect(JSON.stringify(result)).not.toContain('user_id');
    expect(EVENT_SELECT_COLUMNS).toBe('id, title, date, notes, created_at, updated_at');
    expect(calls).toEqual([
      { method: 'from', args: ['events'] },
      { method: 'select', args: ['id, title, date, notes, created_at, updated_at'] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'gte', args: ['date', '2026-12-01'] },
      { method: 'lte', args: ['date', '2026-12-31'] },
    ]);
  });

  it('getEventById short-circuits non-UUID ids and filters by user_id', async () => {
    const { client: badClient, calls: badCalls } = fakeSupabase({});
    expect(await getEventById(badClient, USER_ID, 'bad')).toEqual({
      ok: true,
      status: 'not_found',
    });
    expect(badCalls).toEqual([]);

    const { client, calls } = fakeSupabase({
      fromResults: {
        events: [
          {
            data: {
              id: EVENT_ID,
              title: 'Event',
              date: '2026-12-10',
              notes: null,
              created_at: '2026-12-01T00:00:00Z',
              updated_at: '2026-12-01T00:00:00Z',
              user_id: USER_ID,
            },
            error: null,
          },
        ],
      },
    });
    const res = await getEventById(client, USER_ID, EVENT_ID);
    expect(res).toEqual({
      ok: true,
      status: 'found',
      event: {
        id: EVENT_ID,
        title: 'Event',
        date: '2026-12-10',
        notes: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
    });
    expect(calls).toContainEqual({ method: 'eq', args: ['user_id', USER_ID] });
    expect(JSON.stringify(res)).not.toContain('user_id');
  });

  it('createEvent inserts with user_id', async () => {
    const { client, calls } = fakeSupabase({
      fromResults: {
        events: [
          {
            data: {
              id: EVENT_ID,
              title: 'Launch',
              date: '2026-12-15',
              notes: 'Room A',
              created_at: '2026-12-03T10:00:00Z',
              updated_at: '2026-12-03T10:00:00Z',
            },
            error: null,
          },
        ],
      },
    });

    const result = await createEvent(client, USER_ID, {
      title: 'Launch',
      date: '2026-12-15',
      notes: 'Room A',
    });

    expect(result).toEqual({
      ok: true,
      event: {
        id: EVENT_ID,
        title: 'Launch',
        date: '2026-12-15',
        notes: 'Room A',
        created_at: '2026-12-03T10:00:00Z',
        updated_at: '2026-12-03T10:00:00Z',
      },
    });
    expect(calls).toContainEqual({
      method: 'insert',
      args: [{ user_id: USER_ID, title: 'Launch', date: '2026-12-15', notes: 'Room A' }],
    });
  });

  it('updateEvent sets updated_at to current ISO timestamp and filters by user_id', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T12:34:56.789Z'));

    const { client, calls } = fakeSupabase({
      fromResults: {
        events: [
          {
            data: {
              id: EVENT_ID,
              title: 'Updated Launch',
              date: '2026-12-15',
              notes: null,
              created_at: '2026-12-03T10:00:00Z',
              updated_at: '2026-12-03T12:34:56.789Z',
            },
            error: null,
          },
        ],
      },
    });

    const result = await updateEvent(client, USER_ID, EVENT_ID, {
      title: 'Updated Launch',
      notes: null,
    });

    expect(result).toEqual({
      ok: true,
      status: 'updated',
      event: {
        id: EVENT_ID,
        title: 'Updated Launch',
        date: '2026-12-15',
        notes: null,
        created_at: '2026-12-03T10:00:00Z',
        updated_at: '2026-12-03T12:34:56.789Z',
      },
    });
    expect(calls).toContainEqual({
      method: 'update',
      args: [
        {
          title: 'Updated Launch',
          notes: null,
          updated_at: '2026-12-03T12:34:56.789Z',
        },
      ],
    });
    expect(calls).toContainEqual({ method: 'eq', args: ['id', EVENT_ID] });
    expect(calls).toContainEqual({ method: 'eq', args: ['user_id', USER_ID] });
  });

  it('deleteEvent calls delete_planning_record with events and handles deleted/not_found/error', async () => {
    const { client, calls } = fakeSupabase({
      rpcResult: {
        data: { status: 'deleted', id: EVENT_ID, archive_id: 'arch-2' },
        error: null,
      },
    });
    expect(await deleteEvent(client, USER_ID, EVENT_ID, TOKEN_ID)).toEqual({
      ok: true,
      status: 'deleted',
      deleted: { id: EVENT_ID, archive_id: 'arch-2' },
    });
    expect(calls).toEqual([
      {
        method: 'rpc',
        args: [
          'delete_planning_record',
          {
            p_table_name: 'events',
            p_record_id: EVENT_ID,
            p_user_id: USER_ID,
            p_token_id: TOKEN_ID,
          },
        ],
      },
    ]);

    const { client: notFoundClient } = fakeSupabase({
      rpcResult: { data: { status: 'not_found' }, error: null },
    });
    expect(await deleteEvent(notFoundClient, USER_ID, EVENT_ID, null)).toEqual({
      ok: true,
      status: 'not_found',
    });

    const { client: errClient } = fakeSupabase({
      rpcResult: { data: null, error: { message: 'secret postgres error' } },
    });
    const errRes = await deleteEvent(errClient, USER_ID, EVENT_ID, null);
    expect(errRes).toEqual({ ok: false, internalError: true });
    expect(JSON.stringify(errRes)).not.toContain('secret postgres error');
  });
});
