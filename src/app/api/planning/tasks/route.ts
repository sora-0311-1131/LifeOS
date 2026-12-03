import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  logPlanningError,
  planningBadRequest,
  planningInternalError,
  planningJson,
  planningMethodNotAllowed,
} from '@/lib/planning/responses';
import {
  createTask,
  listTasks,
  validateCreateTaskInput,
  validateTaskListQuery,
} from '@/lib/planning/tasks-service';
import { readJsonObject } from '@/lib/planning/validation';
import { createAdminClient } from '@/utils/supabase/admin';

export const dynamic = 'force-dynamic';

const ALLOWED_METHODS = ['GET', 'POST'] as const;

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'tasks', 'read');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const queryCheck = validateTaskListQuery(new URL(request.url).searchParams);
    if (!queryCheck.ok) {
      return planningBadRequest(queryCheck.details);
    }

    const result = await listTasks(createAdminClient(), auth.userId, queryCheck.value);
    if (!result.ok) {
      return planningInternalError();
    }

    return planningJson({ tasks: result.tasks }, 200);
  } catch (err) {
    logPlanningError('GET /api/planning/tasks failed', err);
    return planningInternalError();
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'tasks', 'write');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const parsed = await readJsonObject(request);
    if (!parsed.ok) {
      return planningBadRequest(parsed.details);
    }

    const inputCheck = validateCreateTaskInput(parsed.data);
    if (!inputCheck.ok) {
      return planningBadRequest(inputCheck.details);
    }

    const result = await createTask(createAdminClient(), auth.userId, inputCheck.value);
    if (!result.ok) {
      return result.kind === 'bad_request'
        ? planningBadRequest(result.details)
        : planningInternalError();
    }

    return planningJson({ task: result.task }, 201);
  } catch (err) {
    logPlanningError('POST /api/planning/tasks failed', err);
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
