import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  createNonGoal,
  listNonGoals,
  validateCreateNonGoalPayload,
  validateListNonGoalsQuery,
} from '@/lib/planning/non-goals-service';
import {
  logPlanningError,
  planningBadRequest,
  planningInternalError,
  planningJson,
  planningMethodNotAllowed,
} from '@/lib/planning/responses';
import { readJsonObject } from '@/lib/planning/validation';
import { createAdminClient } from '@/utils/supabase/admin';

const ALLOWED_METHODS = ['GET', 'POST'] as const;

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const auth = await authenticatePlanningRequest(request, 'non_goals', 'read');
    if (!auth.ok) return auth.response;

    const queryCheck = validateListNonGoalsQuery(new URL(request.url).searchParams);
    if (!queryCheck.ok) {
      return planningBadRequest(queryCheck.details);
    }

    const result = await listNonGoals(createAdminClient(), auth.userId, queryCheck.value);
    if (!result.ok) {
      return planningInternalError();
    }

    return planningJson({ non_goals: result.nonGoals });
  } catch (err) {
    logPlanningError('Unexpected error in GET /api/planning/non-goals', err);
    return planningInternalError();
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const auth = await authenticatePlanningRequest(request, 'non_goals', 'write');
    if (!auth.ok) return auth.response;

    const bodyResult = await readJsonObject(request);
    if (!bodyResult.ok) {
      return planningBadRequest(bodyResult.details);
    }

    const inputCheck = validateCreateNonGoalPayload(bodyResult.data);
    if (!inputCheck.ok) {
      return planningBadRequest(inputCheck.details);
    }

    const result = await createNonGoal(createAdminClient(), auth.userId, inputCheck.value);
    if (!result.ok) {
      if ('status' in result && result.status === 400) {
        return planningBadRequest(result.details);
      }
      return planningInternalError();
    }

    return planningJson({ non_goal: result.nonGoal }, 201);
  } catch (err) {
    logPlanningError('Unexpected error in POST /api/planning/non-goals', err);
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
