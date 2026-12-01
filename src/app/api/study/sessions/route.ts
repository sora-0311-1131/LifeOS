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
import {
  toStudySessionDto,
  type StudyCategoryRow,
  type StudySessionRow,
} from '@/types/study';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request);
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const url = new URL(request.url);
  const needsReviewOnly = url.searchParams.get('needs_review') === 'true';
  const unregisteredSpotOnly = url.searchParams.get('unregistered_spot') === 'true';
  const categoryId = parseOptionalString(url.searchParams.get('category_id')) ?? null;

  if (categoryId !== null && !UUID_REGEX.test(categoryId)) {
    return NextResponse.json(
      { error: 'category_id query parameter must be a valid UUID.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const rawLimitParam = url.searchParams.get('limit');
  let limit = 50;
  if (rawLimitParam !== null) {
    const trimmed = rawLimitParam.trim();
    const parsed = trimmed.length > 0 ? Number(trimmed) : Number.NaN;
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
      return NextResponse.json(
        { error: 'limit query parameter must be an integer between 1 and 200.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    limit = parsed;
  }

  const rawOffsetParam = url.searchParams.get('offset');
  let offset = 0;
  if (rawOffsetParam !== null) {
    const trimmed = rawOffsetParam.trim();
    const parsed = trimmed.length > 0 ? Number(trimmed) : Number.NaN;
    if (!Number.isInteger(parsed) || parsed < 0) {
      return NextResponse.json(
        { error: 'offset query parameter must be a non-negative integer.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    offset = parsed;
  }

  const supabase = await getStudySupabaseClient(auth);
  let query = supabase
    .from('study_sessions')
    .select('*')
    .eq('user_id', auth.userId)
    .order('started_at', { ascending: false })
    .range(offset, offset + limit);

  if (needsReviewOnly) {
    query = query.eq('needs_review', true);
  }
  if (unregisteredSpotOnly) {
    query = query
      .is('spot_id', null)
      .or('and(latitude.not.is.null,longitude.not.is.null),wifi_ssid.not.is.null');
  }
  if (categoryId) {
    query = query.eq('category_id', categoryId);
  }

  const [{ data: sessions, error: sessionsError }, { data: categories, error: catError }] =
    await Promise.all([
      query,
      supabase
        .from('study_categories')
        .select('id, name, color')
        .eq('user_id', auth.userId),
    ]);

  if (sessionsError || catError) {
    return NextResponse.json(
      { error: 'Failed to load sessions.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const catMap = new Map<string, Pick<StudyCategoryRow, 'name' | 'color'>>();
  for (const cat of (categories ?? []) as Array<Pick<StudyCategoryRow, 'id' | 'name' | 'color'>>) {
    catMap.set(cat.id, { name: cat.name, color: cat.color });
  }

  const rawRows = (sessions ?? []) as StudySessionRow[];
  const hasMore = rawRows.length > limit;
  const pageRows = hasMore ? rawRows.slice(0, limit) : rawRows;

  const items = pageRows.map((row) =>
    toStudySessionDto(row, catMap.get(row.category_id) ?? { name: 'Unknown', color: '#6B7280' })
  );

  return NextResponse.json({ sessions: items, has_more: hasMore }, { status: 200, headers: NO_STORE_HEADERS });
}

export async function POST(request: Request): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request, { requiredScope: 'study:write' });
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const parsed = await parseJsonObject(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE_HEADERS });
  }
  const body = parsed.data;

  const categoryId = parseOptionalString(body.category_id);
  if (!categoryId) {
    return NextResponse.json(
      { error: 'category_id is required.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!body.started_at || !body.ended_at) {
    return NextResponse.json(
      { error: 'started_at and ended_at are required for manual session creation.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const startRes = parseOccurredAt(body.started_at);
  const endRes = parseOccurredAt(body.ended_at);
  if (!startRes.ok) {
    return NextResponse.json(
      { error: `started_at: ${startRes.error}` },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (!endRes.ok) {
    return NextResponse.json(
      { error: `ended_at: ${endRes.error}` },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (endRes.date.getTime() < startRes.date.getTime()) {
    return NextResponse.json(
      { error: 'ended_at must be >= started_at.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const goalId = parseOptionalString(body.goal_id) ?? null;
  const projectId = parseOptionalString(body.project_id) ?? null;
  const taskId = parseOptionalString(body.task_id) ?? null;

  const supabase = await getStudySupabaseClient(auth);
  const [{ data: category }, ownership] = await Promise.all([
    supabase
      .from('study_categories')
      .select('id, name, color')
      .eq('id', categoryId)
      .eq('user_id', auth.userId)
      .maybeSingle(),
    verifyPlanEntityOwnership(supabase, auth.userId, {
      goal_id: goalId,
      project_id: projectId,
      task_id: taskId,
    }),
  ]);

  if (!category) {
    return NextResponse.json(
      { error: 'Category not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }
  if (!ownership.ok) {
    return NextResponse.json({ error: ownership.error }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const spotId = parseOptionalString(body.spot_id) ?? null;
  let locationLabel = parseOptionalString(body.location_label) ?? 'Other';

  if (spotId) {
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
    locationLabel = spot.name;
  }

  const settings = await getStudySettings(supabase, auth.userId);
  const durationSec = Math.round((endRes.date.getTime() - startRes.date.getTime()) / 1000);

  const { data: inserted, error: insertError } = await supabase
    .from('study_sessions')
    .insert({
      user_id: auth.userId,
      category_id: category.id,
      spot_id: spotId,
      goal_id: goalId,
      project_id: projectId,
      task_id: taskId,
      location_label: locationLabel,
      memo: parseOptionalString(body.memo) ?? null,
      tag_id: 'web_manual',
      day_type: getDayType(startRes.date, settings.day_boundary_hour),
      univ_period: getUnivPeriod(startRes.date, settings.univ_periods),
      started_at: startRes.date.toISOString(),
      ended_at: endRes.date.toISOString(),
      duration_sec: durationSec,
      needs_review: false,
    })
    .select('*')
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: 'Failed to create manual session.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { session: toStudySessionDto(inserted as StudySessionRow, category) },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}
