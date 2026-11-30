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
 *
 * - A session that matches a spot gets that spot's id and name.
 * - A session that matches nothing is left untouched if it has no spot (so labels kept from a
 *   deleted spot or set by hand are not wiped to "Other"); a session that pointed at a spot but
 *   no longer matches any (only reachable with `include_all`) is reset to unregistered / "Other".
 * - Changes are written in batches grouped by target spot to keep the number of queries low.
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
  const UPDATE_CHUNK_SIZE = 200;
  let lastId: string | null = null;
  let evaluatedCount = 0;
  let updatedCount = 0;
  const failedSessionIds: string[] = [];
  // key: `${spotId ?? ''}` -> target values and the session ids to move there
  const pending = new Map<string, { spot_id: string | null; location_label: string; ids: string[] }>();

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
          updated_count: 0,
          failed_count: 0,
          failed_session_ids: [],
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

      let target: { spot_id: string | null; location_label: string } | null = null;
      if (match) {
        target = { spot_id: match.spot.id, location_label: match.spot.name };
      } else if (row.spot_id !== null) {
        target = { spot_id: null, location_label: 'Other' };
      }

      if (
        target &&
        (row.spot_id !== target.spot_id || row.location_label !== target.location_label)
      ) {
        const key = target.spot_id ?? '';
        const group = pending.get(key) ?? { ...target, ids: [] };
        group.ids.push(row.id);
        pending.set(key, group);
      }
    }

    lastId = rows[rows.length - 1].id;
    if (rows.length < PAGE_SIZE) {
      break;
    }
  }

  for (const group of pending.values()) {
    for (let i = 0; i < group.ids.length; i += UPDATE_CHUNK_SIZE) {
      const chunk = group.ids.slice(i, i + UPDATE_CHUNK_SIZE);
      const { error: updateError } = await supabase
        .from('study_sessions')
        .update({ spot_id: group.spot_id, location_label: group.location_label })
        .eq('user_id', auth.userId)
        .in('id', chunk);
      if (updateError) {
        failedSessionIds.push(...chunk);
      } else {
        updatedCount += chunk.length;
      }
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
