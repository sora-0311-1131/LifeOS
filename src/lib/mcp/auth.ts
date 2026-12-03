import 'server-only';

import type { NextResponse } from 'next/server';
import { resolveStudyAuth } from '@/lib/study/auth';
import { logMcpError, mcpInternalError, mcpUnauthorized } from './http';

/**
 * Bearer-only authentication for `POST /api/mcp`.
 * Spec: docs/mcp/spec.md §3.
 */

export interface McpAuthContext {
  userId: string;
  tokenId: string | null;
  scopes: readonly string[];
}

export type McpAuthResult =
  | { ok: true; auth: McpAuthContext }
  | { ok: false; response: NextResponse };

/**
 * Authenticates an MCP request with a Personal API Token (`Authorization: Bearer <token>`).
 *
 * - No `Authorization` header: 401 without calling `resolveStudyAuth`, so browser cookies are never used.
 * - `resolveStudyAuth` is called WITHOUT `requiredScope` / `requiredScopes`: `initialize` / `ping` /
 *   `tools/list` must work for any valid token, and per-tool scopes are checked later with
 *   `hasPlanningScope`. Passing `requiredScopes: []` would reject every token with 403.
 * - A success whose `method` is not `'bearer'` is rejected with 401 (defense in depth against a cookie fallback).
 * - Invalid, malformed or revoked tokens all get the same fixed 401 body; the reason is never returned or logged.
 */
export async function authenticateMcpRequest(request: Request): Promise<McpAuthResult> {
  if (request.headers.get('authorization') === null) {
    return { ok: false, response: mcpUnauthorized() };
  }

  try {
    const auth = await resolveStudyAuth(request);

    if (!auth.ok || auth.method !== 'bearer' || !auth.userId) {
      return { ok: false, response: mcpUnauthorized() };
    }

    return {
      ok: true,
      auth: {
        userId: auth.userId,
        tokenId: auth.tokenId ?? null,
        scopes: auth.scopes ?? [],
      },
    };
  } catch (err) {
    logMcpError('Authentication failed', err);
    return { ok: false, response: mcpInternalError() };
  }
}
