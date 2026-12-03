import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock('@supabase/ssr', () => ({
  createServerClient: (...args: unknown[]) => {
    mocks.createServerClient(...args);
    return { auth: { getUser: mocks.getUser } };
  },
}));

import {
  isBearerCapableApiPath,
  isSelfAuthenticatedApiPath,
  updateSession,
} from '../middleware';

function request(path: string, headers?: Record<string, string>): NextRequest {
  return new NextRequest(new URL(path, 'http://localhost:3000'), { headers });
}

function isLoginRedirect(res: Response): boolean {
  const location = res.headers.get('location');
  return res.status >= 300 && res.status < 400 && location !== null && new URL(location).pathname === '/login';
}

describe('isBearerCapableApiPath', () => {
  it.each([
    '/api/study',
    '/api/study/status',
    '/api/muse',
    '/api/muse/tasks',
    '/api/planning',
    '/api/planning/tasks',
    '/api/planning/non-goals',
    '/api/planning/tasks/123',
    '/api/mcp',
  ])('accepts %s', (path) => {
    expect(isBearerCapableApiPath(path)).toBe(true);
  });

  it.each([
    '/api/museum',
    '/api/muse-tasks',
    '/api/studying',
    '/api/planning-x',
    '/api/planning_tasks',
    '/api/mcp-x',
    '/api/mcpx',
    '/api/settings/tokens',
    '/muse',
    '/planning',
    '/tasks',
  ])('rejects %s', (path) => {
    expect(isBearerCapableApiPath(path)).toBe(false);
  });
});

describe('isSelfAuthenticatedApiPath', () => {
  it.each([
    '/api/muse/tasks',
    '/api/study/status',
    '/api/planning',
    '/api/planning/tasks',
    '/api/planning/periods/123',
    '/api/mcp',
    '/api/settings/tokens',
    '/api/settings/tokens/abc',
  ])('treats %s as self-authenticated', (path) => {
    expect(isSelfAuthenticatedApiPath(path)).toBe(true);
  });

  it.each(['/api/museum', '/api/planning-x', '/api/mcp-x', '/planning', '/tasks', '/settings'])(
    'does not treat %s as self-authenticated',
    (path) => {
      expect(isSelfAuthenticatedApiPath(path)).toBe(false);
    }
  );
});

describe('updateSession', () => {
  beforeEach(() => {
    mocks.createServerClient.mockReset();
    mocks.getUser.mockReset();
    mocks.getUser.mockResolvedValue({ data: { user: null } });
  });

  it('skips the cookie session refresh for /api/muse/* with a Bearer header', async () => {
    const res = await updateSession(
      request('/api/muse/tasks', { authorization: 'Bearer test-token' })
    );

    expect(isLoginRedirect(res)).toBe(false);
    expect(mocks.createServerClient).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it('does not redirect an unauthenticated /api/muse/* request without a header to /login', async () => {
    const res = await updateSession(request('/api/muse/tasks'));

    expect(isLoginRedirect(res)).toBe(false);
  });

  it('still redirects unauthenticated page requests to /login', async () => {
    const res = await updateSession(request('/tasks'));

    expect(isLoginRedirect(res)).toBe(true);
  });

  it('still redirects a look-alike path such as /api/museum to /login', async () => {
    const res = await updateSession(request('/api/museum'));

    expect(isLoginRedirect(res)).toBe(true);
  });

  it('keeps skipping the session refresh for Bearer /api/study/* requests', async () => {
    const res = await updateSession(
      request('/api/study/status', { authorization: 'Bearer test-token' })
    );

    expect(isLoginRedirect(res)).toBe(false);
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it('skips the cookie session refresh for /api/planning/* with a Bearer header', async () => {
    const res = await updateSession(
      request('/api/planning/tasks', { authorization: 'Bearer test-token' })
    );

    expect(isLoginRedirect(res)).toBe(false);
    expect(mocks.createServerClient).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it('does not redirect an unauthenticated /api/planning/* request without a header to /login', async () => {
    const res = await updateSession(request('/api/planning/tasks'));

    expect(isLoginRedirect(res)).toBe(false);
  });

  it('still redirects a look-alike path such as /api/planning-x to /login', async () => {
    const res = await updateSession(request('/api/planning-x'));

    expect(isLoginRedirect(res)).toBe(true);
  });

  it('skips the cookie session refresh for /api/mcp with a Bearer header', async () => {
    const res = await updateSession(request('/api/mcp', { authorization: 'Bearer test-token' }));

    expect(isLoginRedirect(res)).toBe(false);
    expect(mocks.createServerClient).not.toHaveBeenCalled();
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it('does not redirect an unauthenticated /api/mcp request without a header to /login', async () => {
    const res = await updateSession(request('/api/mcp'));

    expect(isLoginRedirect(res)).toBe(false);
  });

  it('still redirects a look-alike path such as /api/mcp-x to /login', async () => {
    const res = await updateSession(request('/api/mcp-x'));

    expect(isLoginRedirect(res)).toBe(true);
  });
});
