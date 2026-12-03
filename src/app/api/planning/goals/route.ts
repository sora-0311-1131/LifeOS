import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  createGoal,
  listGoals,
  validateCreateGoalBody,
  validateListGoalsQuery,
} from '@/lib/planning/goals-service';
import {
  logPlanningError,
  planningBadRequest,
  planningInternalError,
  planningJson,
  planningMethodNotAllowed,
} from '@/lib/planning/responses';
import { readJsonObject } from '@/lib/planning/validation';
import { createAdminClient } from '@/utils/supabase/admin';

export const dynamic = 'force-dynamic';

const ALLOWED_METHODS = ['GET', 'POST'] as const;

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'goals', 'read');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const queryCheck = validateListGoalsQuery(new URL(request.url).searchParams);
    if (!queryCheck.ok) {
      return planningBadRequest(queryCheck.details);
    }

    const result = await listGoals(createAdminClient(), auth.userId, queryCheck.value);
    if (!result.ok) {
      return planningInternalError();
    }

    return planningJson({ goals: result.goals }, 200);
  } catch (err) {
    logPlanningError('GET /api/planning/goals failed', err);
    return planningInternalError();
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'goals', 'write');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const bodyResult = await readJsonObject(request);
    if (!bodyResult.ok) {
      return planningBadRequest(bodyResult.details);
    }

    const validation = validateCreateGoalBody(bodyResult.data);
    if (!validation.ok) {
      return planningBadRequest(validation.details);
    }

    const result = await createGoal(createAdminClient(), auth.userId, validation.value);
    if (!result.ok) {
      return result.status === 400
        ? planningBadRequest(result.details)
        : planningInternalError();
    }

    return planningJson({ goal: result.goal }, 201);
  } catch (err) {
    logPlanningError('POST /api/planning/goals failed', err);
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
