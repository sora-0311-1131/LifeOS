import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  deletePeriod,
  getPeriodById,
  parseUpdatePeriodInput,
  updatePeriod,
} from '@/lib/planning/periods-service';
import {
  logPlanningError,
  planningBadRequest,
  planningConflict,
  planningInternalError,
  planningJson,
  planningMethodNotAllowed,
  planningNotFound,
} from '@/lib/planning/responses';
import { isValidUuid, readJsonObject } from '@/lib/planning/validation';
import { createAdminClient } from '@/utils/supabase/admin';

export const dynamic = 'force-dynamic';

const ALLOWED_METHODS = ['GET', 'PATCH', 'DELETE'] as const;

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'periods', 'read');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await getPeriodById(createAdminClient(), auth.userId, id);
    if (!result.ok) {
      return result.kind === 'not_found' ? planningNotFound() : planningInternalError();
    }

    return planningJson({ period: result.period }, 200);
  } catch (err) {
    logPlanningError('Unexpected error in GET /api/planning/periods/[id]', err);
    return planningInternalError();
  }
}

export async function PATCH(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'periods', 'write');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const parsedBody = await readJsonObject(request);
    if (!parsedBody.ok) {
      return planningBadRequest(parsedBody.details);
    }

    const validated = parseUpdatePeriodInput(parsedBody.data);
    if (!validated.ok) {
      return planningBadRequest(validated.details);
    }

    const result = await updatePeriod(createAdminClient(), auth.userId, id, validated.value);
    if (!result.ok) {
      if (result.kind === 'not_found') return planningNotFound();
      if (result.kind === 'validation') return planningBadRequest(result.details);
      return planningInternalError();
    }

    return planningJson({ period: result.period }, 200);
  } catch (err) {
    logPlanningError('Unexpected error in PATCH /api/planning/periods/[id]', err);
    return planningInternalError();
  }
}

export async function DELETE(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'periods', 'delete');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await deletePeriod(createAdminClient(), auth.userId, id, auth.tokenId);
    if (!result.ok) {
      if (result.kind === 'not_found') return planningNotFound();
      if (result.kind === 'conflict') {
        return planningConflict(result.children ? { children: result.children } : undefined);
      }
      return planningInternalError();
    }

    return planningJson({ deleted: result.deleted }, 200);
  } catch (err) {
    logPlanningError('Unexpected error in DELETE /api/planning/periods/[id]', err);
    return planningInternalError();
  }
}

export async function POST(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}

export async function PUT(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}
