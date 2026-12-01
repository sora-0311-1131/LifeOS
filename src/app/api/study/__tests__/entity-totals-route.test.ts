import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mockResolveStudyAuth = vi.fn();
const mockGetStudySupabaseClient = vi.fn();
const mockGetStudyEntityTotals = vi.fn();

vi.mock('@/lib/study/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/study/auth')>('@/lib/study/auth');
  return {
    ...actual,
    resolveStudyAuth: (...args: unknown[]) => mockResolveStudyAuth(...args),
    getStudySupabaseClient: (...args: unknown[]) => mockGetStudySupabaseClient(...args),
  };
});

vi.mock('@/lib/study/entity-totals-service', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/study/entity-totals-service')>(
      '@/lib/study/entity-totals-service'
    );
  return {
    ...actual,
    getStudyEntityTotals: (...args: unknown[]) => mockGetStudyEntityTotals(...args),
  };
});

import { GET } from '../entity-totals/route';

describe('GET /api/study/entity-totals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockResolveStudyAuth.mockResolvedValue({
      ok: false,
      status: 401,
      error: 'Unauthorized',
    });

    const res = await GET(new Request('http://localhost/api/study/entity-totals'));
    expect(res.status).toBe(401);
  });

  it('returns 200 with entity totals for authenticated user', async () => {
    const fakeSupabase = {};
    const payload = {
      by_task: { 'task-1': { total_sec: 1500, session_count: 2 } },
      by_project: { 'proj-1': { total_sec: 3000, session_count: 3 } },
      by_goal: { 'goal-1': { total_sec: 3000, session_count: 3 } },
      active_session: null,
      categories: [],
    };
    mockResolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'session',
    });
    mockGetStudySupabaseClient.mockResolvedValue(fakeSupabase);
    mockGetStudyEntityTotals.mockResolvedValue(payload);

    const res = await GET(new Request('http://localhost/api/study/entity-totals'));
    expect(res.status).toBe(200);
    expect(mockGetStudyEntityTotals).toHaveBeenCalledWith(fakeSupabase, 'user-1');
    expect(await res.json()).toEqual(payload);
  });
});
