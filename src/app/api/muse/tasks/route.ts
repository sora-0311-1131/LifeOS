import { NextResponse } from 'next/server';
import { getRequiredPlanningScopes } from '@/lib/api-tokens/scopes';
import { listOpenTasks } from '@/lib/muse/tasks-service';
import { resolveStudyAuth } from '@/lib/study/auth';
import { createAdminClient } from '@/utils/supabase/admin';

/**
 * GET /api/muse/tasks
 * Read-only list of the token owner's open tasks for Muse (AI assistant).
 * Spec: docs/muse/tasks-api.md
 *
 * - Bearer only: a Personal API Token with the `tasks:read` or `planning:read` scope. Browser cookies are never used.
 * - Error bodies are fixed strings; no token, SQL, stack trace, key or env var name is returned or logged.
 */

const REQUIRED_SCOPES = getRequiredPlanningScopes('tasks', 'read');

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

function jsonError(status: 401 | 403 | 405 | 500, error: string, extraHeaders?: Record<string, string>) {
  return NextResponse.json({ error }, { status, headers: { ...NO_STORE_HEADERS, ...extraHeaders } });
}

const unauthorized = () => jsonError(401, 'Unauthorized');
const forbidden = () => jsonError(403, 'Forbidden');
const internalError = () => jsonError(500, 'Internal Server Error');
const methodNotAllowed = () => jsonError(405, 'Method Not Allowed', { Allow: 'GET' });

export async function GET(request: Request): Promise<NextResponse> {
  // Bearer only: without this check, resolveStudyAuth would fall back to the browser cookie session.
  if (request.headers.get('authorization') === null) {
    return unauthorized();
  }

  try {
    const auth = await resolveStudyAuth(request, { requiredScopes: REQUIRED_SCOPES });
    if (!auth.ok) {
      return auth.status === 403 ? forbidden() : unauthorized();
    }
    if (auth.method !== 'bearer') {
      return unauthorized();
    }

    // Service Role (Muse has no user session); listOpenTasks always filters by auth.userId.
    const result = await listOpenTasks(createAdminClient(), auth.userId);
    if (!result.ok) {
      console.error('[api/muse/tasks] Failed to list open tasks');
      return internalError();
    }

    return NextResponse.json({ tasks: result.tasks }, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    // Log only the error type: messages may contain configuration details.
    console.error('[api/muse/tasks] Unexpected error:', err instanceof Error ? err.name : 'unknown');
    return internalError();
  }
}

export async function POST(): Promise<NextResponse> {
  return methodNotAllowed();
}

export async function PUT(): Promise<NextResponse> {
  return methodNotAllowed();
}

export async function PATCH(): Promise<NextResponse> {
  return methodNotAllowed();
}

export async function DELETE(): Promise<NextResponse> {
  return methodNotAllowed();
}
