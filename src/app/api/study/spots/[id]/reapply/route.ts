import { NextResponse } from 'next/server';
import {
  authErrorResponse,
  getStudySupabaseClient,
  resolveStudyAuth,
} from '@/lib/study/auth';
import { findMatchingSpot } from '@/lib/study/geo';
import type { StudySpotRow } from '@/types/study';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * Re-evaluates the user's registered spots (using Wi-Fi SSID priority & nested smallest-radius geofencing)
 * against historical sessions with recorded coordinates or Wi-Fi SSIDs.
 * Defaults to unregistered sessions (`spot_id IS NULL`); pass `{ "include_all": true }`
 * to re-evaluate all sessions.
 */
export async function POST(request: Request, context: RouteContext): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request, { requiredScope: 'study:write' });
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json(
      { error: 'Invalid spot ID.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let includeAll = false;
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json(
          { error: 'Request body must be a JSON object.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      const rawIncludeAll = (parsed as Record<string, unknown>).include_all;
      if (rawIncludeAll !== undefined && typeof rawIncludeAll !== 'boolean') {
        return NextResponse.json(
          { error: 'include_all must be a boolean.' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      includeAll = rawIncludeAll ?? false;
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON payload.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  const supabase = await getStudySupabaseClient(auth);
  const { data: allSpots, error: spotsError } = await supabase
    .from('study_spots')
    .select('*')
    .eq('user_id', auth.userId);
  if (spotsError) {
    return NextResponse.json(
      { error: 'Failed to load spots.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const spots = (allSpots ?? []) as StudySpotRow[];
  if (!spots.some((s) => s.id === id)) {
    return NextResponse.json(
      { error: 'Spot not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const PAGE_SIZE = 500;
  let lastId: string | null = null;
  let evaluatedCount = 0;
  let updatedCount = 0;
  const failedSessionIds: string[] = [];

  while (true) {
    let sessionsQuery = supabase
      .from('study_sessions')
      .select('id, spot_id, location_label, latitude, longitude, wifi_ssid')
      .eq('user_id', auth.userId)
      .or('and(latitude.not.is.null,longitude.not.is.null),wifi_ssid.not.is.null')
      .order('id', { ascending: true })
      .limit(PAGE_SIZE);

    if (!includeAll) {
      sessionsQuery = sessionsQuery.is('spot_id', null);
    }
    if (lastId !== null) {
      sessionsQuery = sessionsQuery.gt('id', lastId);
    }

    const { data: batch, error: sessionsError } = await sessionsQuery;
    if (sessionsError) {
      return NextResponse.json(
        {
          error: 'Failed to load sessions for reapply.',
          evaluated_count: evaluatedCount,
          updated_count: updatedCount,
          failed_count: failedSessionIds.length,
          failed_session_ids: failedSessionIds,
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const rows = batch ?? [];
    if (rows.length === 0) {
      break;
    }

    for (const row of rows) {
      evaluatedCount += 1;
      const match = findMatchingSpot(row.latitude, row.longitude, spots, row.wifi_ssid);
      const nextSpotId = match?.spot.id ?? null;
      const nextLabel = match?.spot.name ?? 'Other';

      if (row.spot_id !== nextSpotId || row.location_label !== nextLabel) {
        const { error: updateError } = await supabase
          .from('study_sessions')
          .update({ spot_id: nextSpotId, location_label: nextLabel })
          .eq('id', row.id)
          .eq('user_id', auth.userId);
        if (updateError) {
          failedSessionIds.push(row.id);
        } else {
          updatedCount += 1;
        }
      }
    }

    lastId = rows[rows.length - 1].id;
    if (rows.length < PAGE_SIZE) {
      break;
    }
  }

  const failedCount = failedSessionIds.length;
  return NextResponse.json(
    {
      evaluated_count: evaluatedCount,
      updated_count: updatedCount,
      failed_count: failedCount,
      failed_session_ids: failedSessionIds,
    },
    { status: failedCount > 0 ? 500 : 200, headers: NO_STORE_HEADERS }
  );
}
