import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  createProject,
  listProjects,
  validateCreateProjectInput,
  validateListProjectsQuery,
} from '@/lib/planning/projects-service';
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
  const auth = await authenticatePlanningRequest(request, 'projects', 'read');
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const { searchParams } = new URL(request.url);
    const queryResult = validateListProjectsQuery(searchParams);
    if (!queryResult.ok) {
      return planningBadRequest(queryResult.details);
    }

    const result = await listProjects(createAdminClient(), auth.userId, queryResult.value);
    if (!result.ok) {
      logPlanningError('Failed to list projects', result.cause);
      return planningInternalError();
    }

    return planningJson({ projects: result.projects }, 200);
  } catch (err) {
    logPlanningError('Failed to list projects', err);
    return planningInternalError();
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await authenticatePlanningRequest(request, 'projects', 'write');
  if (!auth.ok) {
    return auth.response;
  }

  const bodyResult = await readJsonObject(request);
  if (!bodyResult.ok) {
    return planningBadRequest(bodyResult.details);
  }

  const inputResult = validateCreateProjectInput(bodyResult.data);
  if (!inputResult.ok) {
    return planningBadRequest(inputResult.details);
  }

  try {
    const result = await createProject(createAdminClient(), auth.userId, inputResult.value);
    if (!result.ok) {
      if (result.kind === 'bad_request') {
        return planningBadRequest(result.details);
      }
      logPlanningError('Failed to create project', result.cause);
      return planningInternalError();
    }

    return planningJson({ project: result.project }, 201);
  } catch (err) {
    logPlanningError('Failed to create project', err);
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
