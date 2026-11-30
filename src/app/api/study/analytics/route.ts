import { NextResponse } from 'next/server';
import { getStudyAnalyticsData } from '@/lib/study/analytics-service';
import {
  authErrorResponse,
  getStudySupabaseClient,
  resolveStudyAuth,
} from '@/lib/study/auth';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request);
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  const url = new URL(request.url);
  const rawDays = url.searchParams.get('days');

  let days = 90;
  if (rawDays !== null) {
    const trimmed = rawDays.trim();
    const parsed = trimmed.length > 0 ? Number(trimmed) : Number.NaN;
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
      return NextResponse.json(
        { error: 'days query parameter must be an integer between 1 and 365.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    days = parsed;
  }

  try {
    const supabase = await getStudySupabaseClient(auth);
    const data = await getStudyAnalyticsData(supabase, auth.userId, days);
    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: 'Failed to load analytics data.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
