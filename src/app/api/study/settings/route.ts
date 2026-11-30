import { NextResponse } from 'next/server';
import {
  parseJsonObject,
  parseUnivPeriodsOrDefault,
  validateUnivPeriods,
} from '@/lib/study/admin-validation';
import {
  authErrorResponse,
  getStudySupabaseClient,
  resolveStudyAuth,
} from '@/lib/study/auth';
import { getStudySettings } from '@/lib/study/study-service';
import type { StudySettingsRow } from '@/types/study';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request);
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const supabase = await getStudySupabaseClient(auth);
  const settings = await getStudySettings(supabase, auth.userId);
  return NextResponse.json({ settings }, { status: 200, headers: NO_STORE_HEADERS });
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
  const updates: Record<string, unknown> = {};

  if (body.day_boundary_hour !== undefined) {
    if (
      typeof body.day_boundary_hour !== 'number' ||
      !Number.isInteger(body.day_boundary_hour) ||
      body.day_boundary_hour < 0 ||
      body.day_boundary_hour > 6
    ) {
      return NextResponse.json(
        { error: 'day_boundary_hour must be an integer between 0 and 6.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.day_boundary_hour = body.day_boundary_hour;
  }

  if (body.streak_min_minutes !== undefined) {
    if (
      typeof body.streak_min_minutes !== 'number' ||
      !Number.isInteger(body.streak_min_minutes) ||
      body.streak_min_minutes < 0 ||
      body.streak_min_minutes > 1440
    ) {
      return NextResponse.json(
        { error: 'streak_min_minutes must be an integer between 0 and 1440.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.streak_min_minutes = body.streak_min_minutes;
  }

  if (body.daily_goal_weekday_min !== undefined) {
    if (
      typeof body.daily_goal_weekday_min !== 'number' ||
      !Number.isInteger(body.daily_goal_weekday_min) ||
      body.daily_goal_weekday_min <= 0 ||
      body.daily_goal_weekday_min > 1440
    ) {
      return NextResponse.json(
        { error: 'daily_goal_weekday_min must be an integer between 1 and 1440.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.daily_goal_weekday_min = body.daily_goal_weekday_min;
  }

  if (body.daily_goal_weekend_min !== undefined) {
    if (
      typeof body.daily_goal_weekend_min !== 'number' ||
      !Number.isInteger(body.daily_goal_weekend_min) ||
      body.daily_goal_weekend_min <= 0 ||
      body.daily_goal_weekend_min > 1440
    ) {
      return NextResponse.json(
        { error: 'daily_goal_weekend_min must be an integer between 1 and 1440.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.daily_goal_weekend_min = body.daily_goal_weekend_min;
  }

  if (body.long_session_warn_min !== undefined) {
    if (
      typeof body.long_session_warn_min !== 'number' ||
      !Number.isInteger(body.long_session_warn_min) ||
      body.long_session_warn_min <= 0 ||
      body.long_session_warn_min > 2880
    ) {
      return NextResponse.json(
        { error: 'long_session_warn_min must be an integer between 1 and 2880.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.long_session_warn_min = body.long_session_warn_min;
  }

  if (body.univ_periods !== undefined) {
    const periodsRes = validateUnivPeriods(body.univ_periods);
    if (!periodsRes.ok) {
      return NextResponse.json(
        { error: periodsRes.error },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.univ_periods = periodsRes.periods;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: 'No updatable fields provided.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const supabase = await getStudySupabaseClient(auth);
  // Upsert so first-time users without a study_settings row can save settings seamlessly
  const { data, error } = await supabase
    .from('study_settings')
    .upsert({ user_id: auth.userId, ...updates }, { onConflict: 'user_id' })
    .select('*')
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: 'Failed to update settings.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const row = data as StudySettingsRow;
  return NextResponse.json(
    {
      settings: {
        ...row,
        univ_periods: parseUnivPeriodsOrDefault(row.univ_periods),
      },
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
