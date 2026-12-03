import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveStudyAuth: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/study/auth', () => ({
  resolveStudyAuth: mocks.resolveStudyAuth,
}));

import { authenticateMcpRequest } from '../auth';

function makeRequest(headers?: Record<string, string>): Request {
  return new Request('http://localhost/api/mcp', { method: 'POST', headers });
}

const bearer = { authorization: 'Bearer lifeos_test_token' };

async function expectUnauthorized(result: Awaited<ReturnType<typeof authenticateMcpRequest>>) {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.response.status).toBe(401);
  expect(result.response.headers.get('Cache-Control')).toBe('no-store');
  expect(await result.response.text()).toBe(JSON.stringify({ error: 'Unauthorized' }));
}

describe('authenticateMcpRequest', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.resolveStudyAuth.mockReset();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('returns 401 without an Authorization header and never checks cookies', async () => {
    await expectUnauthorized(await authenticateMcpRequest(makeRequest()));
    expect(mocks.resolveStudyAuth).not.toHaveBeenCalled();
  });

  it('calls resolveStudyAuth WITHOUT scope options (initialize / tools/list must work for any token)', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
      tokenId: 'tok-1',
      scopes: ['study:write'],
    });

    await authenticateMcpRequest(makeRequest(bearer));

    expect(mocks.resolveStudyAuth).toHaveBeenCalledTimes(1);
    expect(mocks.resolveStudyAuth.mock.calls[0]).toHaveLength(1);
    expect(mocks.resolveStudyAuth).toHaveBeenCalledWith(expect.any(Request));
  });

  it('returns the user, token id and scopes for a valid bearer token', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
      tokenId: 'tok-1',
      scopes: ['planning:read', 'tasks:write'],
    });

    expect(await authenticateMcpRequest(makeRequest(bearer))).toEqual({
      ok: true,
      auth: { userId: 'user-1', tokenId: 'tok-1', scopes: ['planning:read', 'tasks:write'] },
    });
  });

  it('accepts a valid token that has no planning scopes (tools are filtered later)', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      method: 'bearer',
      tokenId: 'tok-1',
      scopes: ['study:write'],
    });

    const result = await authenticateMcpRequest(makeRequest(bearer));

    expect(result.ok).toBe(true);
  });

  it('defaults missing tokenId / scopes to null / []', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: 'user-1', method: 'bearer' });

    expect(await authenticateMcpRequest(makeRequest(bearer))).toEqual({
      ok: true,
      auth: { userId: 'user-1', tokenId: null, scopes: [] },
    });
  });

  it.each([
    ['invalid or revoked token', { ok: false, status: 401, error: 'Invalid or revoked API token' }],
    ['malformed header', { ok: false, status: 401, error: 'Invalid Authorization header format' }],
    ['unexpected 403', { ok: false, status: 403, error: 'Insufficient token scope' }],
  ])('returns a fixed 401 for %s without leaking the reason', async (_label, failure) => {
    mocks.resolveStudyAuth.mockResolvedValue(failure);

    await expectUnauthorized(await authenticateMcpRequest(makeRequest(bearer)));
  });

  it('rejects a non-bearer success (cookie session) with 401', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: 'user-1', method: 'session' });

    await expectUnauthorized(await authenticateMcpRequest(makeRequest(bearer)));
  });

  it('rejects a success without a user id with 401', async () => {
    mocks.resolveStudyAuth.mockResolvedValue({ ok: true, userId: '', method: 'bearer' });

    await expectUnauthorized(await authenticateMcpRequest(makeRequest(bearer)));
  });

  it('returns a fixed 500 when token verification throws, logging only the error type', async () => {
    mocks.resolveStudyAuth.mockRejectedValue(
      new Error('select * from api_tokens failed: SUPABASE_SERVICE_ROLE_KEY missing')
    );

    const result = await authenticateMcpRequest(makeRequest(bearer));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(500);
    expect(result.response.headers.get('Cache-Control')).toBe('no-store');
    const body = await result.response.text();
    expect(body).toBe(JSON.stringify({ error: 'Internal Server Error' }));
    const logged = JSON.stringify(consoleError.mock.calls);
    expect(logged).not.toMatch(/api_tokens|SUPABASE|select|lifeos_test_token/);
    expect(logged).toContain('Error');
  });
});
