import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { verifyOwnedReference } from '../ownership';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const RECORD_ID = '22222222-2222-2222-2222-222222222222';

interface Call {
  method: string;
  args: unknown[];
}

function fakeSupabase(result: { data: unknown; error: unknown }) {
  const calls: Call[] = [];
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
      return result;
    },
  };
  const client = {
    from: (table: string) => {
      calls.push({ method: 'from', args: [table] });
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe('verifyOwnedReference', () => {
  it('queries table filtering by id and user_id and returns exists: true when found', async () => {
    const { client, calls } = fakeSupabase({ data: { id: RECORD_ID }, error: null });

    const result = await verifyOwnedReference(client, 'periods', RECORD_ID, USER_ID);

    expect(result).toEqual({ ok: true, exists: true });
    expect(calls).toEqual([
      { method: 'from', args: ['periods'] },
      { method: 'select', args: ['id'] },
      { method: 'eq', args: ['id', RECORD_ID] },
      { method: 'eq', args: ['user_id', USER_ID] },
      { method: 'maybeSingle', args: [] },
    ]);
  });

  it('returns { ok: true, exists: false } when record is missing or owned by another user', async () => {
    const { client } = fakeSupabase({ data: null, error: null });

    const result = await verifyOwnedReference(client, 'goals', RECORD_ID, USER_ID);

    expect(result).toEqual({ ok: true, exists: false });
  });

  it('returns { ok: true, exists: false } without querying DB when id is not a valid UUID', async () => {
    const { client, calls } = fakeSupabase({ data: { id: 'bad' }, error: null });

    const result = await verifyOwnedReference(client, 'projects', 'not-a-uuid', USER_ID);

    expect(result).toEqual({ ok: true, exists: false });
    expect(calls).toEqual([]);
  });

  it('returns { ok: false, internalError: true } without leaking DB details on error', async () => {
    const { client } = fakeSupabase({
      data: null,
      error: { message: 'permission denied for table projects', code: '42501', details: 'SQL...' },
    });

    const result = await verifyOwnedReference(client, 'projects', RECORD_ID, USER_ID);

    expect(result).toEqual({ ok: false, internalError: true });
    expect(JSON.stringify(result)).not.toMatch(/permission|42501|SQL|projects/);
  });

  it('returns { ok: false, internalError: true } without querying DB when userId is empty', async () => {
    const { client, calls } = fakeSupabase({ data: null, error: null });

    const result = await verifyOwnedReference(client, 'periods', RECORD_ID, '');

    expect(result).toEqual({ ok: false, internalError: true });
    expect(calls).toEqual([]);
  });
});
