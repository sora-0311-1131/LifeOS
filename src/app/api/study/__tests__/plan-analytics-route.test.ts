import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mockResolveStudyAuth = vi.fn();
const mockGetStudySupabaseClient = vi.fn();
const mockGetStudyPlanAnalytics = vi.fn();

vi.mock('@/lib/study/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/study/auth')>('@/lib/study/auth');
  return {
    ...actual,
    resolveStudyAuth: (...args: unknown[]) => mockResolveStudyAuth(...args),
    getStudySupabaseClient: (...args: unknown[]) => mockGetStudySupabaseClient(...args),
  };
});

vi.mock('@/lib/study/plan-analytics-service', async () => {
  const actual = await vi.importActual<typeof import('@/lib/study/plan-analytics-service')>(
    '@/lib/study/plan-analytics-service'
  );
  return {
    ...actual,
    getStudyPlanAnalytics: (...args: unknown[]) => mockGetStudyPlanAnalytics(...args),
  };
});

import { GET } from '../plan-analytics/route';

describe('GET /api/study/plan-analytics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockResolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 401,
      error: 'Unauthorized',
    });

    const res = await GET(new Request('http://localhost/api/study/plan-analytics'));
    expect(res.status).toBe(401);
  });

  it('returns 200 with plan analytics for authenticated user', async () => {
    const fakeSupabase = {};
    const payload = {
      day_boundary_hour: 4,
      periods: [
        {
          period_id: 'period-1',
          name: '2026 Winter',
          start_date: '2026-12-01',
          end_date: '2026-12-31',
          total_sec: 3600,
          session_count: 2,
          active_days: 1,
        },
      ],
      goals: [],
      projects: [],
    };
    mockResolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'session',
    });
    mockGetStudySupabaseClient.mockResolvedValue(fakeSupabase);
    mockGetStudyPlanAnalytics.mockResolvedValue(payload);

    const res = await GET(new Request('http://localhost/api/study/plan-analytics'));
    expect(res.status).toBe(200);
    expect(mockGetStudyPlanAnalytics).toHaveBeenCalledWith(fakeSupabase, 'user-1');
    expect(await res.json()).toEqual(payload);
  });
});
