import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mockResolveStudyAuth = vi.fn();
const mockGetStudySupabaseClient = vi.fn();

vi.mock('@/lib/study/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/study/auth')>('@/lib/study/auth');
  return {
    ...actual,
    resolveStudyAuth: (...args: unknown[]) => mockResolveStudyAuth(...args),
    getStudySupabaseClient: (...args: unknown[]) => mockGetStudySupabaseClient(...args),
  };
});

import { PATCH as patchSession } from '../sessions/[id]/route';
import { PATCH as patchSpot } from '../spots/route';
import { POST as postReapplySpot } from '../spots/[id]/reapply/route';

const AUTH_OK = { ok: true as const, userId: 'user-1', method: 'session' as const };
const SPOT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';

type Op = { method: string; args: unknown[] };
type Call = { table: string; ops: Op[] };
type Resolver = (call: Call) => { data?: unknown; error?: unknown };

/**
 * Minimal chainable Supabase fake: every builder method records itself, and awaiting the
 * chain (or calling maybeSingle/single) asks `resolve` for the result of that call.
 */
function createFakeSupabase(resolve: Resolver) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    const result = () => Promise.resolve({ data: null, error: null, ...resolve(call) });
    const builder: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'is', 'or', 'order', 'limit', 'gt', 'in', 'update']) {
      builder[method] = (...args: unknown[]) => {
        call.ops.push({ method, args });
        return builder;
      };
    }
    builder.maybeSingle = () => result();
    builder.single = () => result();
    builder.then = (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
      result().then(onFulfilled, onRejected);
    return builder;
  };
  return { client: { from }, calls };
}

const isUpdate = (call: Call) => call.ops.some((op) => op.method === 'update');
const opArgs = (call: Call, method: string) =>
  call.ops.filter((op) => op.method === method).map((op) => op.args);

const spotA = {
  id: SPOT_A,
  user_id: 'user-1',
  name: '図書館',
  spot_group: 'Univ',
  latitude: 35.0,
  longitude: 135.0,
  radius_m: 100,
  wifi_ssid: null,
  created_at: '2026-11-01T00:00:00.000Z',
};

describe('spot & session maintenance routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveStudyAuth.mockResolvedValue(AUTH_OK);
  });

  it('reapply (default) moves matching sessions in one batch and keeps unmatched labels', async () => {
    const sessions = [
      { id: 's1', spot_id: null, location_label: 'Other', latitude: 35.0, longitude: 135.0, wifi_ssid: null },
      // Label left over from a deleted spot / set by hand: must not be wiped to "Other"
      { id: 's2', spot_id: null, location_label: '旧スポット', latitude: 36.0, longitude: 140.0, wifi_ssid: null },
      { id: 's3', spot_id: null, location_label: 'Other', latitude: 35.0001, longitude: 135.0001, wifi_ssid: null },
    ];
    const { client, calls } = createFakeSupabase((call) => {
      if (call.table === 'study_spots') return { data: [spotA] };
      if (isUpdate(call)) return { error: null };
      return { data: sessions };
    });
    mockGetStudySupabaseClient.mockResolvedValue(client);

    const res = await postReapplySpot(
      new Request(`http://localhost/api/study/spots/${SPOT_A}/reapply`, { method: 'POST' }),
      { params: Promise.resolve({ id: SPOT_A }) }
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ evaluated_count: 3, updated_count: 2, failed_count: 0 });

    const updates = calls.filter(isUpdate);
    expect(updates).toHaveLength(1);
    expect(opArgs(updates[0], 'update')[0]).toEqual([{ spot_id: SPOT_A, location_label: '図書館' }]);
    expect(opArgs(updates[0], 'in')[0]).toEqual(['id', ['s1', 's3']]);
    expect(opArgs(updates[0], 'eq')).toContainEqual(['user_id', 'user-1']);
  });

  it('reapply (include_all) resets sessions whose spot no longer matches, but not unregistered ones', async () => {
    const sessions = [
      { id: 's4', spot_id: 'moved-spot', location_label: '移転前', latitude: 36.0, longitude: 140.0, wifi_ssid: null },
      { id: 's5', spot_id: null, location_label: '実家', latitude: 36.0, longitude: 140.0, wifi_ssid: null },
    ];
    const { client, calls } = createFakeSupabase((call) => {
      if (call.table === 'study_spots') return { data: [spotA] };
      if (isUpdate(call)) return { error: null };
      return { data: sessions };
    });
    mockGetStudySupabaseClient.mockResolvedValue(client);

    const res = await postReapplySpot(
      new Request(`http://localhost/api/study/spots/${SPOT_A}/reapply`, {
        method: 'POST',
        body: JSON.stringify({ include_all: true }),
      }),
      { params: Promise.resolve({ id: SPOT_A }) }
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ evaluated_count: 2, updated_count: 1 });
    const updates = calls.filter(isUpdate);
    expect(updates).toHaveLength(1);
    expect(opArgs(updates[0], 'update')[0]).toEqual([{ spot_id: null, location_label: 'Other' }]);
    expect(opArgs(updates[0], 'in')[0]).toEqual(['id', ['s4']]);
  });

  it('renaming a spot also relabels the sessions linked to it', async () => {
    const { client, calls } = createFakeSupabase((call) => {
      if (call.table === 'study_spots') return { data: { ...spotA, name: '中央図書館' } };
      return { error: null };
    });
    mockGetStudySupabaseClient.mockResolvedValue(client);

    const res = await patchSpot(
      new Request('http://localhost/api/study/spots', {
        method: 'PATCH',
        body: JSON.stringify({ id: SPOT_A, name: '中央図書館' }),
      })
    );

    expect(res.status).toBe(200);
    const relabel = calls.find((c) => c.table === 'study_sessions' && isUpdate(c));
    expect(relabel).toBeDefined();
    expect(opArgs(relabel!, 'update')[0]).toEqual([{ location_label: '中央図書館' }]);
    expect(opArgs(relabel!, 'eq')).toEqual([
      ['user_id', 'user-1'],
      ['spot_id', SPOT_A],
    ]);
  });

  it('updating a spot without renaming does not touch sessions', async () => {
    const { client, calls } = createFakeSupabase((call) => {
      if (call.table === 'study_spots') return { data: { ...spotA, radius_m: 200 } };
      return { error: null };
    });
    mockGetStudySupabaseClient.mockResolvedValue(client);

    const res = await patchSpot(
      new Request('http://localhost/api/study/spots', {
        method: 'PATCH',
        body: JSON.stringify({ id: SPOT_A, radius_m: 200 }),
      })
    );

    expect(res.status).toBe(200);
    expect(calls.some((c) => c.table === 'study_sessions')).toBe(false);
  });

  it('reopening a session (ended_at: null) clears stop_event_id', async () => {
    const existing = {
      id: SESSION_ID,
      user_id: 'user-1',
      category_id: 'cat-1',
      started_at: '2026-11-27T10:00:00.000Z',
      ended_at: '2026-11-27T11:00:00.000Z',
      duration_sec: 3600,
      stop_event_id: 'evt-stop-1',
    };
    const { client, calls } = createFakeSupabase((call) => {
      if (call.table === 'study_categories') return { data: { name: '英語', color: '#8B5CF6' } };
      if (isUpdate(call)) {
        return { data: { ...existing, ended_at: null, duration_sec: null, stop_event_id: null } };
      }
      return { data: existing };
    });
    mockGetStudySupabaseClient.mockResolvedValue(client);

    const res = await patchSession(
      new Request(`http://localhost/api/study/sessions/${SESSION_ID}`, {
        method: 'PATCH',
        body: JSON.stringify({ ended_at: null }),
      }),
      { params: Promise.resolve({ id: SESSION_ID }) }
    );

    expect(res.status).toBe(200);
    const update = calls.find(isUpdate);
    expect(opArgs(update!, 'update')[0]).toEqual([
      { ended_at: null, duration_sec: null, stop_event_id: null },
    ]);
  });
});
