import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mockResolveStudyAuth = vi.fn();
const mockGetStudySupabaseClient = vi.fn();
const mockGetStudyDashboardData = vi.fn();
const mockGetStudyAnalyticsData = vi.fn();
const mockVerifyPlanEntityOwnership = vi.fn();

vi.mock('@/lib/study/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/study/auth')>('@/lib/study/auth');
  return {
    ...actual,
    resolveStudyAuth: (...args: unknown[]) => mockResolveStudyAuth(...args),
    getStudySupabaseClient: (...args: unknown[]) => mockGetStudySupabaseClient(...args),
  };
});

vi.mock('@/lib/study/dashboard-service', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/study/dashboard-service')>(
      '@/lib/study/dashboard-service'
    );
  return {
    ...actual,
    getStudyDashboardData: (...args: unknown[]) => mockGetStudyDashboardData(...args),
  };
});

vi.mock('@/lib/study/analytics-service', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/study/analytics-service')>(
      '@/lib/study/analytics-service'
    );
  return {
    ...actual,
    getStudyAnalyticsData: (...args: unknown[]) => mockGetStudyAnalyticsData(...args),
  };
});

vi.mock('@/lib/study/study-service', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/study/study-service')>('@/lib/study/study-service');
  return {
    ...actual,
    verifyPlanEntityOwnership: (...args: unknown[]) => mockVerifyPlanEntityOwnership(...args),
  };
});

import { GET as getDashboard } from '../dashboard/route';
import { GET as getAnalytics } from '../analytics/route';
import { GET as getSessions } from '../sessions/route';
import { PATCH as patchSession, DELETE as deleteSession } from '../sessions/[id]/route';
import { DELETE as deleteCategory } from '../categories/route';
import { GET as getSpots } from '../spots/route';
import { POST as postReapplySpot } from '../spots/[id]/reapply/route';
import { PATCH as patchSettings } from '../settings/route';

const AUTH_OK = { ok: true as const, userId: 'user-1', method: 'session' as const };
const AUTH_401 = { ok: false as const, status: 401 as const, error: 'Unauthorized' };
const VALID_UUID = '11111111-1111-4111-8111-111111111111';

describe('Study dashboard, analytics, and CRUD API routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyPlanEntityOwnership.mockResolvedValue({ ok: true });
  });

  it('enforces auth (401) across dashboard, analytics, sessions, categories, spots, and settings', async () => {
    mockResolveStudyAuth.mockResolvedValue(AUTH_401);

    expect((await getDashboard(new Request('http://localhost/api/study/dashboard'))).status).toBe(
      401
    );
    expect((await getAnalytics(new Request('http://localhost/api/study/analytics'))).status).toBe(
      401
    );
    expect((await getSessions(new Request('http://localhost/api/study/sessions'))).status).toBe(
      401
    );
    expect(
      (
        await deleteSession(new Request(`http://localhost/api/study/sessions/${VALID_UUID}`), {
          params: Promise.resolve({ id: VALID_UUID }),
        })
      ).status
    ).toBe(401);
    expect(
      (
        await deleteCategory(
          new Request(`http://localhost/api/study/categories?id=${VALID_UUID}`, {
            method: 'DELETE',
          })
        )
      ).status
    ).toBe(401);
    expect((await getSpots(new Request('http://localhost/api/study/spots'))).status).toBe(401);
    expect(
      (
        await postReapplySpot(
          new Request(`http://localhost/api/study/spots/${VALID_UUID}/reapply`, { method: 'POST' }),
          { params: Promise.resolve({ id: VALID_UUID }) }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await patchSettings(
          new Request('http://localhost/api/study/settings', {
            method: 'PATCH',
            body: JSON.stringify({ day_boundary_hour: 4 }),
          })
        )
      ).status
    ).toBe(401);
  });

  it('enforces upper/lower bounds on dashboard limit and analytics days (400 on out-of-range)', async () => {
    mockResolveStudyAuth.mockResolvedValue(AUTH_OK);
    mockGetStudySupabaseClient.mockResolvedValue({ fake: true });

    expect(
      (await getDashboard(new Request('http://localhost/api/study/dashboard?limit=0'))).status
    ).toBe(400);
    expect(
      (await getDashboard(new Request('http://localhost/api/study/dashboard?limit=201'))).status
    ).toBe(400);
    expect(
      (await getDashboard(new Request('http://localhost/api/study/dashboard?date=2026-02-30')))
        .status
    ).toBe(400);

    expect(
      (await getAnalytics(new Request('http://localhost/api/study/analytics?days=0'))).status
    ).toBe(400);
    expect(
      (await getAnalytics(new Request('http://localhost/api/study/analytics?days=366'))).status
    ).toBe(400);
    expect(
      (await getAnalytics(new Request('http://localhost/api/study/analytics?days=30.5'))).status
    ).toBe(400);

    mockGetStudyAnalyticsData.mockResolvedValue({ days: 1, total_sec: 0 });
    const okRes = await getAnalytics(new Request('http://localhost/api/study/analytics?days=1'));
    expect(okRes.status).toBe(200);
    expect(mockGetStudyAnalyticsData).toHaveBeenCalledWith({ fake: true }, 'user-1', 1);
  });

  it('returns 409 when deleting a category referenced by existing sessions (23503)', async () => {
    mockResolveStudyAuth.mockResolvedValue(AUTH_OK);
    mockGetStudySupabaseClient.mockResolvedValue({
      from: () => ({
        delete: () => ({
          eq: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: async () => ({
                  data: null,
                  error: { code: '23503', message: 'foreign key violation' },
                }),
              }),
            }),
          }),
        }),
      }),
    });

    const res = await deleteCategory(
      new Request(`http://localhost/api/study/categories?id=${VALID_UUID}`, { method: 'DELETE' })
    );
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error).toContain('Archive');
  });

  it('rejects PATCH /api/study/sessions/[id] when retroactive task_id is not owned by user', async () => {
    mockResolveStudyAuth.mockResolvedValue(AUTH_OK);
    mockVerifyPlanEntityOwnership.mockResolvedValue({
      ok: false,
      error: 'Invalid or inaccessible task_id.',
    });
    mockGetStudySupabaseClient.mockResolvedValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: VALID_UUID,
                  user_id: 'user-1',
                  category_id: 'cat-1',
                  started_at: '2026-11-27T10:00:00.000Z',
                  ended_at: '2026-11-27T11:00:00.000Z',
                },
                error: null,
              }),
            }),
          }),
        }),
      }),
    });

    const res = await patchSession(
      new Request(`http://localhost/api/study/sessions/${VALID_UUID}`, {
        method: 'PATCH',
        body: JSON.stringify({ task_id: 'other-users-task' }),
      }),
      { params: Promise.resolve({ id: VALID_UUID }) }
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid or inaccessible task_id.' });
  });

  it('upserts study_settings on PATCH /api/study/settings for first-time users', async () => {
    mockResolveStudyAuth.mockResolvedValue(AUTH_OK);
    const upsertSpy = vi.fn(() => ({
      select: () => ({
        single: async () => ({
          data: {
            user_id: 'user-1',
            day_boundary_hour: 3,
            streak_min_minutes: 30,
            daily_goal_weekday_min: 180,
            daily_goal_weekend_min: 360,
            long_session_warn_min: 360,
            univ_periods: [],
            updated_at: '2026-12-01T00:00:00.000Z',
          },
          error: null,
        }),
      }),
    }));
    mockGetStudySupabaseClient.mockResolvedValue({
      from: () => ({ upsert: upsertSpy }),
    });

    const res = await patchSettings(
      new Request('http://localhost/api/study/settings', {
        method: 'PATCH',
        body: JSON.stringify({ day_boundary_hour: 3 }),
      })
    );
    expect(res.status).toBe(200);
    expect(upsertSpy).toHaveBeenCalledWith(
      { user_id: 'user-1', day_boundary_hour: 3 },
      { onConflict: 'user_id' }
    );
  });

  it('validates and forwards category_id filter on GET /api/study/sessions', async () => {
    mockResolveStudyAuth.mockResolvedValue(AUTH_OK);
    mockGetStudySupabaseClient.mockResolvedValue({ fake: true });

    const invalidRes = await getSessions(
      new Request('http://localhost/api/study/sessions?category_id=not-a-uuid')
    );
    expect(invalidRes.status).toBe(400);

    const eqCalls: Array<[string, unknown]> = [];
    const sessionQuery: Record<string, unknown> = {
      select: () => sessionQuery,
      eq: (col: string, val: unknown) => {
        eqCalls.push([col, val]);
        return sessionQuery;
      },
      order: () => sessionQuery,
      range: () => sessionQuery,
      then: (resolve: (value: { data: unknown[]; error: null }) => void) =>
        Promise.resolve({ data: [], error: null }).then(resolve),
    };
    const catQuery: Record<string, unknown> = {
      select: () => catQuery,
      eq: () => Promise.resolve({ data: [], error: null }),
    };
    mockGetStudySupabaseClient.mockResolvedValue({
      from: (table: string) => (table === 'study_sessions' ? sessionQuery : catQuery),
    });

    const okRes = await getSessions(
      new Request(`http://localhost/api/study/sessions?category_id=${VALID_UUID}`)
    );
    expect(okRes.status).toBe(200);
    expect(eqCalls).toContainEqual(['category_id', VALID_UUID]);
  });
});
