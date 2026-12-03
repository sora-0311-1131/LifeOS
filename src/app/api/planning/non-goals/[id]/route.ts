import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  deleteNonGoal,
  getNonGoalById,
  updateNonGoal,
  validateUpdateNonGoalPayload,
} from '@/lib/planning/non-goals-service';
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

const ALLOWED_METHODS = ['GET', 'PATCH', 'DELETE'] as const;

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const auth = await authenticatePlanningRequest(request, 'non_goals', 'read');
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await getNonGoalById(createAdminClient(), auth.userId, id);
    if (!result.ok) {
      return planningInternalError();
    }
    if (result.status === 'not_found') {
      return planningNotFound();
    }

    return planningJson({ non_goal: result.nonGoal });
  } catch (err) {
    logPlanningError('Unexpected error in GET /api/planning/non-goals/[id]', err);
    return planningInternalError();
  }
}

export async function PATCH(request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const auth = await authenticatePlanningRequest(request, 'non_goals', 'write');
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const bodyResult = await readJsonObject(request);
    if (!bodyResult.ok) {
      return planningBadRequest(bodyResult.details);
    }

    const patchCheck = validateUpdateNonGoalPayload(bodyResult.data);
    if (!patchCheck.ok) {
      return planningBadRequest(patchCheck.details);
    }

    const result = await updateNonGoal(createAdminClient(), auth.userId, id, patchCheck.value);
    if (!result.ok) {
      if ('status' in result && result.status === 400) {
        return planningBadRequest(result.details);
      }
      return planningInternalError();
    }
    if (result.status === 'not_found') {
      return planningNotFound();
    }

    return planningJson({ non_goal: result.nonGoal });
  } catch (err) {
    logPlanningError('Unexpected error in PATCH /api/planning/non-goals/[id]', err);
    return planningInternalError();
  }
}

export async function DELETE(request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const auth = await authenticatePlanningRequest(request, 'non_goals', 'delete');
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await deleteNonGoal(createAdminClient(), auth.userId, id, auth.tokenId);
    if (!result.ok) {
      return planningInternalError();
    }
    if (result.status === 'not_found') {
      return planningNotFound();
    }

    return planningJson({ deleted: result.deleted });
  } catch (err) {
    logPlanningError('Unexpected error in DELETE /api/planning/non-goals/[id]', err);
    return planningInternalError();
  }
}

export async function POST(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}

export async function PUT(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}
