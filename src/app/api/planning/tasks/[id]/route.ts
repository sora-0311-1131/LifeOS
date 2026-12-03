import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  logPlanningError,
  planningBadRequest,
  planningInternalError,
  planningJson,
  planningMethodNotAllowed,
  planningNotFound,
} from '@/lib/planning/responses';
import {
  deleteTask,
  getTaskById,
  updateTask,
  validatePatchTaskInput,
} from '@/lib/planning/tasks-service';
import { isValidUuid, readJsonObject } from '@/lib/planning/validation';
import { createAdminClient } from '@/utils/supabase/admin';

export const dynamic = 'force-dynamic';

const ALLOWED_METHODS = ['GET', 'PATCH', 'DELETE'] as const;

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'tasks', 'read');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await getTaskById(createAdminClient(), auth.userId, id);
    if (!result.ok) {
      return result.kind === 'not_found' ? planningNotFound() : planningInternalError();
    }

    return planningJson({ task: result.task }, 200);
  } catch (err) {
    logPlanningError('GET /api/planning/tasks/[id] failed', err);
    return planningInternalError();
  }
}

export async function PATCH(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'tasks', 'write');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const parsed = await readJsonObject(request);
    if (!parsed.ok) {
      return planningBadRequest(parsed.details);
    }

    const patchCheck = validatePatchTaskInput(parsed.data);
    if (!patchCheck.ok) {
      return planningBadRequest(patchCheck.details);
    }

    const result = await updateTask(createAdminClient(), auth.userId, id, patchCheck.value);
    if (!result.ok) {
      if (result.kind === 'bad_request') {
        return planningBadRequest(result.details);
      }
      return result.kind === 'not_found' ? planningNotFound() : planningInternalError();
    }

    return planningJson({ task: result.task }, 200);
  } catch (err) {
    logPlanningError('PATCH /api/planning/tasks/[id] failed', err);
    return planningInternalError();
  }
}

export async function DELETE(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'tasks', 'delete');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await deleteTask(createAdminClient(), auth.userId, id, auth.tokenId);
    if (!result.ok) {
      return result.kind === 'not_found' ? planningNotFound() : planningInternalError();
    }

    return planningJson({ deleted: result.deleted }, 200);
  } catch (err) {
    logPlanningError('DELETE /api/planning/tasks/[id] failed', err);
    return planningInternalError();
  }
}

export async function POST(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}

export async function PUT(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}
