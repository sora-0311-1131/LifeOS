import { NextResponse } from 'next/server';
import { parseJsonObject } from '@/lib/study/admin-validation';
import {
  authErrorResponse,
  getStudySupabaseClient,
  resolveStudyAuth,
} from '@/lib/study/auth';
import {
  getStudySettings,
  parseOccurredAt,
  parseOptionalString,
  verifyPlanEntityOwnership,
} from '@/lib/study/study-service';
import { getDayType, getUnivPeriod } from '@/lib/study/time';
import { toStudySessionDto, type StudySessionRow } from '@/types/study';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request, { requiredScope: 'study:write' });
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json(
      { error: 'Invalid session ID.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = await parseJsonObject(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE_HEADERS });
  }
  const body = parsed.data;

  const supabase = await getStudySupabaseClient(auth);
  const { data: existing, error: findError } = await supabase
    .from('study_sessions')
    .select('*')
    .eq('id', id)
    .eq('user_id', auth.userId)
    .maybeSingle();

  if (findError) {
    return NextResponse.json(
      { error: 'Failed to fetch session.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!existing) {
    return NextResponse.json(
      { error: 'Session not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const current = existing as StudySessionRow;
  const updates: Record<string, unknown> = {};

  let nextStartedAt = new Date(current.started_at);
  let nextEndedAt: Date | null = current.ended_at ? new Date(current.ended_at) : null;

  if (body.started_at !== undefined) {
    if (typeof body.started_at !== 'string' || body.started_at.trim().length === 0) {
      return NextResponse.json(
        { error: 'started_at must be a non-empty ISO 8601 timestamp string.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const res = parseOccurredAt(body.started_at);
    if (!res.ok) {
      return NextResponse.json(
        { error: `started_at: ${res.error}` },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    nextStartedAt = res.date;
    updates.started_at = nextStartedAt.toISOString();

    const settings = await getStudySettings(supabase, auth.userId);
    updates.day_type = getDayType(nextStartedAt, settings.day_boundary_hour);
    updates.univ_period = getUnivPeriod(nextStartedAt, settings.univ_periods);
  }

  if (body.ended_at !== undefined) {
    if (body.ended_at === null) {
      // Reopen: also drop the old stop idempotency key, otherwise a later stop that reuses it
      // would be treated as "already processed" and the session would stay open.
      nextEndedAt = null;
      updates.ended_at = null;
      updates.duration_sec = null;
      updates.stop_event_id = null;
    } else {
      if (typeof body.ended_at !== 'string' || body.ended_at.trim().length === 0) {
        return NextResponse.json(
          { error: 'ended_at must be null or a non-empty ISO 8601 timestamp string.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const res = parseOccurredAt(body.ended_at);
      if (!res.ok) {
        return NextResponse.json(
          { error: `ended_at: ${res.error}` },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      nextEndedAt = res.date;
      updates.ended_at = nextEndedAt.toISOString();
    }
  }

  if (nextEndedAt !== null) {
    if (nextEndedAt.getTime() < nextStartedAt.getTime()) {
      return NextResponse.json(
        { error: 'ended_at must be >= started_at.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (body.started_at !== undefined || body.ended_at !== undefined) {
      updates.duration_sec = Math.round((nextEndedAt.getTime() - nextStartedAt.getTime()) / 1000);
    }
  }

  if (body.category_id !== undefined) {
    const categoryId = parseOptionalString(body.category_id);
    if (!categoryId) {
      return NextResponse.json(
        { error: 'category_id must be a non-empty string.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const { data: cat } = await supabase
      .from('study_categories')
      .select('id')
      .eq('id', categoryId)
      .eq('user_id', auth.userId)
      .maybeSingle();
    if (!cat) {
      return NextResponse.json(
        { error: 'Category not found.' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    updates.category_id = categoryId;
  }

  if (body.spot_id !== undefined) {
    if (body.spot_id === null || body.spot_id === '') {
      updates.spot_id = null;
      if (body.location_label === undefined) {
        updates.location_label = 'Other';
      }
    } else {
      const spotId = parseOptionalString(body.spot_id);
      if (!spotId) {
        return NextResponse.json(
          { error: 'Invalid spot_id.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const { data: spot } = await supabase
        .from('study_spots')
        .select('id, name')
        .eq('id', spotId)
        .eq('user_id', auth.userId)
        .maybeSingle();
      if (!spot) {
        return NextResponse.json(
          { error: 'Spot not found.' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }
      updates.spot_id = spot.id;
      updates.location_label = spot.name;
    }
  }

  // Optional Plan x Actual retroactive binding updates
  const planRefsToVerify: {
    goal_id?: string | null;
    project_id?: string | null;
    task_id?: string | null;
  } = {};

  if (body.goal_id !== undefined) {
    const goalId = parseOptionalString(body.goal_id) ?? null;
    updates.goal_id = goalId;
    if (goalId) planRefsToVerify.goal_id = goalId;
  }
  if (body.project_id !== undefined) {
    const projectId = parseOptionalString(body.project_id) ?? null;
    updates.project_id = projectId;
    if (projectId) planRefsToVerify.project_id = projectId;
  }
  if (body.task_id !== undefined) {
    const taskId = parseOptionalString(body.task_id) ?? null;
    updates.task_id = taskId;
    if (taskId) planRefsToVerify.task_id = taskId;
  }

  if (Object.keys(planRefsToVerify).length > 0) {
    const ownership = await verifyPlanEntityOwnership(supabase, auth.userId, planRefsToVerify);
    if (!ownership.ok) {
      return NextResponse.json(
        { error: ownership.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  if (body.location_label !== undefined) {
    const label = parseOptionalString(body.location_label);
    if (!label) {
      return NextResponse.json(
        { error: 'location_label must be non-empty.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.location_label = label;
  }

  if (body.memo !== undefined) {
    updates.memo = parseOptionalString(body.memo) ?? null;
  }

  if (body.needs_review !== undefined) {
    if (typeof body.needs_review !== 'boolean') {
      return NextResponse.json(
        { error: 'needs_review must be a boolean.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.needs_review = body.needs_review;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: 'No updatable fields provided.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { data: updated, error: updateError } = await supabase
    .from('study_sessions')
    .update(updates)
    .eq('id', id)
    .eq('user_id', auth.userId)
    .select('*')
    .single();

  if (updateError) {
    if (updateError.code === '23505') {
      return NextResponse.json(
        { error: 'Cannot reopen session while another session is active.' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: 'Failed to update session.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const updatedRow = updated as StudySessionRow;
  const { data: cat } = await supabase
    .from('study_categories')
    .select('name, color')
    .eq('id', updatedRow.category_id)
    .eq('user_id', auth.userId)
    .maybeSingle();

  return NextResponse.json(
    { session: toStudySessionDto(updatedRow, cat ?? { name: 'Unknown', color: '#6B7280' }) },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function DELETE(request: Request, context: RouteContext): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request, { requiredScope: 'study:write' });
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json(
      { error: 'Invalid session ID.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const supabase = await getStudySupabaseClient(auth);
  const { data: deleted, error } = await supabase
    .from('study_sessions')
    .delete()
    .eq('id', id)
    .eq('user_id', auth.userId)
    .select('id')
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: 'Failed to delete session.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!deleted) {
    return NextResponse.json(
      { error: 'Session not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ deleted_id: deleted.id }, { status: 200, headers: NO_STORE_HEADERS });
}
