import type { NextResponse } from 'next/server';
import { authenticatePlanningRequest } from '@/lib/planning/auth';
import {
  createEvent,
  listEvents,
  validateCreateEventPayload,
  validateListEventsQuery,
} from '@/lib/planning/events-service';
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
    const auth = await authenticatePlanningRequest(request, 'events', 'read');
    if (!auth.ok) return auth.response;

    const queryCheck = validateListEventsQuery(new URL(request.url).searchParams);
    if (!queryCheck.ok) {
      return planningBadRequest(queryCheck.details);
    }

    const result = await listEvents(createAdminClient(), auth.userId, queryCheck.value);
    if (!result.ok) {
      return planningInternalError();
    }

    return planningJson({ events: result.events });
  } catch (err) {
    logPlanningError('Unexpected error in GET /api/planning/events', err);
    return planningInternalError();
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const auth = await authenticatePlanningRequest(request, 'events', 'write');
    if (!auth.ok) return auth.response;

    const bodyResult = await readJsonObject(request);
    if (!bodyResult.ok) {
      return planningBadRequest(bodyResult.details);
    }

    const inputCheck = validateCreateEventPayload(bodyResult.data);
    if (!inputCheck.ok) {
      return planningBadRequest(inputCheck.details);
    }

    const result = await createEvent(createAdminClient(), auth.userId, inputCheck.value);
    if (!result.ok) {
      return planningInternalError();
    }

    return planningJson({ event: result.event }, 201);
  } catch (err) {
    logPlanningError('Unexpected error in POST /api/planning/events', err);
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
