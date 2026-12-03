import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  deleteEvent,
  getEventById,
  updateEvent,
  validateUpdateEventPayload,
} from '@/lib/planning/events-service';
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
    const auth = await authenticatePlanningRequest(request, 'events', 'read');
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await getEventById(createAdminClient(), auth.userId, id);
    if (!result.ok) {
      return planningInternalError();
    }
    if (result.status === 'not_found') {
      return planningNotFound();
    }

    return planningJson({ event: result.event });
  } catch (err) {
    logPlanningError('Unexpected error in GET /api/planning/events/[id]', err);
    return planningInternalError();
  }
}

export async function PATCH(request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const auth = await authenticatePlanningRequest(request, 'events', 'write');
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const bodyResult = await readJsonObject(request);
    if (!bodyResult.ok) {
      return planningBadRequest(bodyResult.details);
    }

    const patchCheck = validateUpdateEventPayload(bodyResult.data);
    if (!patchCheck.ok) {
      return planningBadRequest(patchCheck.details);
    }

    const result = await updateEvent(createAdminClient(), auth.userId, id, patchCheck.value);
    if (!result.ok) {
      if ('status' in result && result.status === 400) {
        return planningBadRequest(result.details);
      }
      return planningInternalError();
    }
    if (result.status === 'not_found') {
      return planningNotFound();
    }

    return planningJson({ event: result.event });
  } catch (err) {
    logPlanningError('Unexpected error in PATCH /api/planning/events/[id]', err);
    return planningInternalError();
  }
}

export async function DELETE(request: Request, { params }: RouteContext): Promise<NextResponse> {
  try {
    const auth = await authenticatePlanningRequest(request, 'events', 'delete');
    if (!auth.ok) return auth.response;

    const { id } = await params;
    if (!isValidUuid(id)) {
      return planningNotFound();
    }

    const result = await deleteEvent(createAdminClient(), auth.userId, id, auth.tokenId);
    if (!result.ok) {
      return planningInternalError();
    }
    if (result.status === 'not_found') {
      return planningNotFound();
    }

    return planningJson({ deleted: result.deleted });
  } catch (err) {
    logPlanningError('Unexpected error in DELETE /api/planning/events/[id]', err);
    return planningInternalError();
  }
}

export async function POST(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}

export async function PUT(): Promise<NextResponse> {
  return planningMethodNotAllowed(ALLOWED_METHODS);
}
