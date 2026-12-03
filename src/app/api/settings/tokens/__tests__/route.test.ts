import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  insert: vi.fn(),
}));

vi.mock('server-only', () => ({}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {} })),
}));

vi.mock('@/utils/supabase/server', () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser } }),
}));

vi.mock('@/utils/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        mocks.insert(row);
        return {
          select: () => ({
            single: async () => ({
              data: {
                id: 'token-id',
                name: row.name,
                token_prefix: row.token_prefix,
                scopes: row.scopes,
                last_used_at: null,
                revoked_at: null,
                created_at: '2026-12-03T00:00:00Z',
              },
              error: null,
            }),
          }),
        };
      },
    }),
  }),
}));

import { POST } from '../route';

function postRequest(body: unknown): Request {
  return new Request('http://localhost/api/settings/tokens', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/settings/tokens scopes', () => {
  beforeEach(() => {
    mocks.getUser.mockReset();
    mocks.insert.mockReset();
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });
  });

  it('issues a token with study:write when scopes are omitted', async () => {
    const res = await POST(postRequest({ name: 'iPhone' }));

    expect(res.status).toBe(201);
    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 'user-1', scopes: ['study:write'] })
    );
    expect((await res.json()).token.scopes).toEqual(['study:write']);
  });

  it('issues a token with tasks:read only', async () => {
    const res = await POST(postRequest({ name: 'Muse', scopes: ['tasks:read'] }));

    expect(res.status).toBe(201);
    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({ scopes: ['tasks:read'] })
    );
  });

  it('issues a token with planning summary scopes', async () => {
    const scopes = ['planning:read', 'planning:write', 'planning:delete'];
    const res = await POST(postRequest({ name: 'Muse Full', scopes }));

    expect(res.status).toBe(201);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ scopes }));
    expect((await res.json()).token.scopes).toEqual(scopes);
  });

  it('issues a token with per-table planning scopes', async () => {
    const scopes = [
      'periods:read',
      'goals:write',
      'non_goals:delete',
      'projects:read',
      'tasks:write',
      'events:delete',
    ];
    const res = await POST(postRequest({ name: 'Shortcut', scopes }));

    expect(res.status).toBe(201);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ scopes }));
    expect((await res.json()).token.scopes).toEqual(scopes);
  });

  it.each([
    ['an empty array', []],
    ['an unknown scope', ['tasks:admin']],
    ['a hyphenated resource scope', ['non-goals:read']],
    ['a wildcard', ['*']],
    ['a non-array', 'tasks:read'],
  ])('returns 400 for %s without inserting', async (_label, scopes) => {
    const res = await POST(postRequest({ name: 'Muse', scopes }));

    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ error: 'Invalid scopes specified' });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('returns 401 without a session and does not insert', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });

    const res = await POST(postRequest({ name: 'Muse', scopes: ['tasks:read'] }));

    expect(res.status).toBe(401);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
