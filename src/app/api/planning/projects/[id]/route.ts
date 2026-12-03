import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  deleteProject,
  getProjectById,
  updateProject,
  validateUpdateProjectInput,
} from '@/lib/planning/projects-service';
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
  const auth = await authenticatePlanningRequest(request, 'projects', 'read');
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return planningNotFound();
  }

  try {
    const result = await getProjectById(createAdminClient(), auth.userId, id);
    if (!result.ok) {
      if (result.kind === 'not_found') {
        return planningNotFound();
      }
      logPlanningError('Failed to fetch project', result.cause);
      return planningInternalError();
    }

    return planningJson({ project: result.project }, 200);
  } catch (err) {
    logPlanningError('Failed to fetch project', err);
    return planningInternalError();
  }
}

export async function PATCH(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'projects', 'write');
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return planningNotFound();
  }

  const bodyResult = await readJsonObject(request);
  if (!bodyResult.ok) {
    return planningBadRequest(bodyResult.details);
  }

  const patchResult = validateUpdateProjectInput(bodyResult.data);
  if (!patchResult.ok) {
    return planningBadRequest(patchResult.details);
  }

  try {
    const result = await updateProject(createAdminClient(), auth.userId, id, patchResult.value);
    if (!result.ok) {
      if (result.kind === 'bad_request') {
        return planningBadRequest(result.details);
      }
      if (result.kind === 'not_found') {
        return planningNotFound();
      }
      logPlanningError('Failed to update project', result.cause);
      return planningInternalError();
    }

    return planningJson({ project: result.project }, 200);
  } catch (err) {
    logPlanningError('Failed to update project', err);
    return planningInternalError();
  }
}

export async function DELETE(request: Request, { params }: RouteContext): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'projects', 'delete');
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return planningNotFound();
  }

  try {
    const result = await deleteProject(createAdminClient(), auth.userId, auth.tokenId, id);
    if (!result.ok) {
      if (result.kind === 'not_found') {
        return planningNotFound();
      }
      logPlanningError('Failed to delete project', result.cause);
      return planningInternalError();
    }

    return planningJson({ deleted: result.deleted }, 200);
  } catch (err) {
    logPlanningError('Failed to delete project', err);
    return planningInternalError();
  }
}

export async function POST(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}

export async function PUT(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}
