import { NextResponse } from 'next/server';
import {
  authErrorResponse,
  getStudySupabaseClient,
  resolveStudyAuth,
} from '@/lib/study/auth';
import { getStudyPlanAnalytics } from '@/lib/study/plan-analytics-service';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request);
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  try {
    const supabase = await getStudySupabaseClient(auth);
    const data = await getStudyPlanAnalytics(supabase, auth.userId);
    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: 'Failed to load plan analytics.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
