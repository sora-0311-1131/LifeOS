import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  createPeriod,
  listPeriods,
  parseCreatePeriodInput,
} from '@/lib/planning/periods-service';
import {
  logPlanningError,
  planningBadRequest,
  planningInternalError,
  planningJson,
  planningMethodNotAllowed,
} from '@/lib/planning/responses';
import { parseQueryParams, readJsonObject } from '@/lib/planning/validation';
import { createAdminClient } from '@/utils/supabase/admin';

export const dynamic = 'force-dynamic';

const ALLOWED_METHODS = ['GET', 'POST'] as const;

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'periods', 'read');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const query = parseQueryParams(searchParams, []);
    if (!query.ok) {
      return planningBadRequest(query.details);
    }

    const result = await listPeriods(createAdminClient(), auth.userId);
    if (!result.ok) {
      return planningInternalError();
    }

    return planningJson({ periods: result.periods }, 200);
  } catch (err) {
    logPlanningError('Unexpected error in GET /api/planning/periods', err);
    return planningInternalError();
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'periods', 'write');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const parsedBody = await readJsonObject(request);
    if (!parsedBody.ok) {
      return planningBadRequest(parsedBody.details);
    }

    const validated = parseCreatePeriodInput(parsedBody.data);
    if (!validated.ok) {
      return planningBadRequest(validated.details);
    }

    const result = await createPeriod(createAdminClient(), auth.userId, validated.value);
    if (!result.ok) {
      return planningInternalError();
    }

    return planningJson({ period: result.period }, 201);
  } catch (err) {
    logPlanningError('Unexpected error in POST /api/planning/periods', err);
    return planningInternalError();
  }
}

export async function PUT(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}

export async function PATCH(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}

export async function DELETE(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}
