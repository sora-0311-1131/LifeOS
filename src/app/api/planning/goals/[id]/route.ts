import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  deleteGoal,
  getGoalById,
  updateGoal,
  validateUpdateGoalBody,
} from '@/lib/planning/goals-service';
import {
  logPlanningError,
  planningBadRequest,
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
  const auth = await authenticatePlanningRequest(request, 'goals', 'read');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await getGoalById(createAdminClient(), auth.userId, id);
    if (!result.ok) {
      return result.status === 404 ? planningNotFound() : planningInternalError();
    }

    return planningJson({ goal: result.goal }, 200);
  } catch (err) {
    logPlanningError('GET /api/planning/goals/[id] failed', err);
    return planningInternalError();
  }
}

export async function PATCH(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'goals', 'write');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const bodyResult = await readJsonObject(request);
    if (!bodyResult.ok) {
      return planningBadRequest(bodyResult.details);
    }

    const validation = validateUpdateGoalBody(bodyResult.data);
    if (!validation.ok) {
      return planningBadRequest(validation.details);
    }

    const result = await updateGoal(
      createAdminClient(),
      auth.userId,
      id,
      validation.value
    );
    if (!result.ok) {
      if (result.status === 400) return planningBadRequest(result.details);
      if (result.status === 404) return planningNotFound();
      return planningInternalError();
    }

    return planningJson({ goal: result.goal }, 200);
  } catch (err) {
    logPlanningError('PATCH /api/planning/goals/[id] failed', err);
    return planningInternalError();
  }
}

export async function DELETE(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'goals', 'delete');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await deleteGoal(
      createAdminClient(),
      auth.userId,
      id,
      auth.tokenId
    );
    if (!result.ok) {
      return result.status === 404 ? planningNotFound() : planningInternalError();
    }

    return planningJson({ deleted: result.deleted }, 200);
  } catch (err) {
    logPlanningError('DELETE /api/planning/goals/[id] failed', err);
    return planningInternalError();
  }
}

export async function POST(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}

export async function PUT(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}
