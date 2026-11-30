import { NextResponse } from 'next/server';
import { isValidSpotGroup, parseJsonObject } from '@/lib/study/admin-validation';
import {
  authErrorResponse,
  getStudySupabaseClient,
  resolveStudyAuth,
} from '@/lib/study/auth';
import { parseSpotWifiSsids } from '@/lib/study/geo';
import { parseCoordinates, parseOptionalString } from '@/lib/study/study-service';
import type { StudySpotRow, UnregisteredWifiSsidItem } from '@/types/study';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request);
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const supabase = await getStudySupabaseClient(auth);
  const [{ data, error }, { data: wifiSessions }] = await Promise.all([
    supabase
      .from('study_spots')
      .select('*')
      .eq('user_id', auth.userId)
      .order('created_at', { ascending: true }),
    supabase
      .from('study_sessions')
      .select('wifi_ssid, location_label, started_at')
      .eq('user_id', auth.userId)
      .not('wifi_ssid', 'is', null)
      .order('started_at', { ascending: false })
      .limit(1000),
  ]);

  if (error) {
    return NextResponse.json(
      { error: 'Failed to load spots.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const spots = (data ?? []) as StudySpotRow[];
  const registeredSsids = new Set<string>();
  for (const spot of spots) {
    for (const ssid of parseSpotWifiSsids(spot.wifi_ssid)) {
      registeredSsids.add(ssid);
    }
  }

  const unregisteredMap = new Map<string, UnregisteredWifiSsidItem>();
  for (const row of wifiSessions ?? []) {
    const ssid = typeof row.wifi_ssid === 'string' ? row.wifi_ssid.trim() : '';
    if (!ssid || registeredSsids.has(ssid)) continue;
    const existing = unregisteredMap.get(ssid);
    if (existing) {
      existing.session_count += 1;
    } else {
      unregisteredMap.set(ssid, {
        ssid,
        session_count: 1,
        last_seen_at: row.started_at as string,
        last_location_label: (row.location_label as string) || 'Other',
      });
    }
  }

  const unregistered_wifi_ssids = Array.from(unregisteredMap.values()).sort(
    (a, b) => b.session_count - a.session_count
  );

  return NextResponse.json(
    { spots, unregistered_wifi_ssids },
    { status: 200, headers: NO_STORE_HEADERS }
  );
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

  const name = parseOptionalString(body.name);
  if (!name) {
    return NextResponse.json(
      { error: 'name is required.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const spotGroup = body.spot_group ?? 'Other';
  if (!isValidSpotGroup(spotGroup)) {
    return NextResponse.json(
      { error: 'spot_group must be one of Home, Univ, Cafe, Other.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const coords = parseCoordinates(body.latitude, body.longitude);
  if (!coords.ok || coords.latitude === null || coords.longitude === null) {
    return NextResponse.json(
      { error: coords.ok ? 'latitude and longitude are required.' : coords.error },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const radiusM = body.radius_m === undefined ? 50 : Number(body.radius_m);
  if (!Number.isInteger(radiusM) || radiusM <= 0 || radiusM > 50_000) {
    return NextResponse.json(
      { error: 'radius_m must be an integer between 1 and 50000.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const wifiSsid = parseOptionalString(body.wifi_ssid) ?? null;

  const supabase = await getStudySupabaseClient(auth);
  const { data, error } = await supabase
    .from('study_spots')
    .insert({
      user_id: auth.userId,
      name,
      spot_group: spotGroup,
      latitude: coords.latitude,
      longitude: coords.longitude,
      radius_m: radiusM,
      wifi_ssid: wifiSsid,
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json(
        { error: 'Spot name already exists.' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: 'Failed to create spot.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ spot: data }, { status: 201, headers: NO_STORE_HEADERS });
}

export async function PATCH(request: Request): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request, { requiredScope: 'study:write' });
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const parsed = await parseJsonObject(request);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE_HEADERS });
  }
  const body = parsed.data;

  const id = parseOptionalString(body.id);
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json(
      { error: 'Valid id is required.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = parseOptionalString(body.name);
    if (!name) {
      return NextResponse.json(
        { error: 'name must be non-empty.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.name = name;
  }
  if (body.spot_group !== undefined) {
    if (!isValidSpotGroup(body.spot_group)) {
      return NextResponse.json(
        { error: 'spot_group must be one of Home, Univ, Cafe, Other.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.spot_group = body.spot_group;
  }
  if (body.latitude !== undefined || body.longitude !== undefined) {
    const coords = parseCoordinates(body.latitude, body.longitude);
    if (!coords.ok || coords.latitude === null || coords.longitude === null) {
      return NextResponse.json(
        { error: coords.ok ? 'Both latitude and longitude are required.' : coords.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.latitude = coords.latitude;
    updates.longitude = coords.longitude;
  }
  if (body.radius_m !== undefined) {
    const radiusM = Number(body.radius_m);
    if (!Number.isInteger(radiusM) || radiusM <= 0 || radiusM > 50_000) {
      return NextResponse.json(
        { error: 'radius_m must be an integer between 1 and 50000.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.radius_m = radiusM;
  }
  if (body.wifi_ssid !== undefined) {
    updates.wifi_ssid = parseOptionalString(body.wifi_ssid) ?? null;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: 'No updatable fields provided.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const supabase = await getStudySupabaseClient(auth);
  const { data, error } = await supabase
    .from('study_spots')
    .update(updates)
    .eq('id', id)
    .eq('user_id', auth.userId)
    .select('*')
    .maybeSingle();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json(
        { error: 'Spot name already exists.' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: 'Failed to update spot.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!data) {
    return NextResponse.json(
      { error: 'Spot not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  // Keep history consistent on rename: sessions linked to this spot show (and filter by)
  // `location_label`, so move them to the new name too.
  if (typeof updates.name === 'string') {
    const { error: relabelError } = await supabase
      .from('study_sessions')
      .update({ location_label: updates.name })
      .eq('user_id', auth.userId)
      .eq('spot_id', id);
    if (relabelError) {
      return NextResponse.json(
        {
          error: 'Spot was renamed, but updating linked session labels failed. Retry the rename.',
          spot: data,
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
  }

  return NextResponse.json({ spot: data }, { status: 200, headers: NO_STORE_HEADERS });
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request, { requiredScope: 'study:write' });
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const url = new URL(request.url);
  const id = parseOptionalString(url.searchParams.get('id'));
  if (!id || !UUID_REGEX.test(id)) {
    return NextResponse.json(
      { error: 'Valid id query parameter is required.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const supabase = await getStudySupabaseClient(auth);
  const { data: deleted, error } = await supabase
    .from('study_spots')
    .delete()
    .eq('id', id)
    .eq('user_id', auth.userId)
    .select('id')
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: 'Failed to delete spot.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!deleted) {
    return NextResponse.json(
      { error: 'Spot not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ deleted_id: deleted.id }, { status: 200, headers: NO_STORE_HEADERS });
}
