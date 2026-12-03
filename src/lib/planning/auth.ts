import 'server-only';

import type { NextResponse } from 'next/server';
import {
  getRequiredPlanningScopes,
  type PlanningAction,
  type PlanningResource,
} from '@/lib/api-tokens/scopes';
import { resolveStudyAuth } from '@/lib/study/auth';
import {
  logPlanningError,
  planningForbidden,
  planningInternalError,
  planningUnauthorized,
} from './responses';

export interface PlanningAuthSuccess {
  ok: true;
  userId: string;
  tokenId: string | null;
  scopes: readonly string[];
}

export interface PlanningAuthFailure {
  ok: false;
  response: NextResponse;
}

export type PlanningAuthResult = PlanningAuthSuccess | PlanningAuthFailure;

/**
 * Authenticates a `/api/planning/*` request using Personal API Token Bearer auth ONLY.
 *
 * - Browser cookie sessions are never accepted: missing `Authorization` header fails
 *   with 401 before calling `resolveStudyAuth`.
 * - Accepts either `<resource>:<action>` or `planning:<action>` (or `*`).
 * - Never leaks `auth.error` or internal details in the response or logs.
 */
export async function authenticatePlanningRequest(
  request: Request,
  resource: PlanningResource,
  action: PlanningAction
): Promise<PlanningAuthResult> {
  if (request.headers.get('authorization') === null) {
    return { ok: false, response: planningUnauthorized() };
  }

  try {
    const requiredScopes = getRequiredPlanningScopes(resource, action);
    const auth = await resolveStudyAuth(request, { requiredScopes });

    if (!auth.ok) {
      return {
        ok: false,
        response: auth.status === 403 ? planningForbidden() : planningUnauthorized(),
      };
    }

    if (auth.method !== 'bearer' || !auth.userId) {
      return { ok: false, response: planningUnauthorized() };
    }

    return {
      ok: true,
      userId: auth.userId,
      tokenId: auth.tokenId ?? null,
      scopes: auth.scopes ?? [],
    };
  } catch (err) {
    logPlanningError('Authentication failed', err);
    return { ok: false, response: planningInternalError() };
  }
}
