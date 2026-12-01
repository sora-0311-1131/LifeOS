import { NextResponse } from 'next/server';
import {
  authErrorResponse,
  getStudySupabaseClient,
  resolveStudyAuth,
} from '@/lib/study/auth';
import { getStudyEntityTotals } from '@/lib/study/entity-totals-service';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(request: Request): Promise<NextResponse> {
  const auth = await resolveStudyAuth(request);
  if (!auth.ok) {
    return authErrorResponse(auth);
  }

  try {
    const supabase = await getStudySupabaseClient(auth);
    const data = await getStudyEntityTotals(supabase, auth.userId);
    return NextResponse.json(data, { status: 200, headers: NO_STORE_HEADERS });
  } catch {
    return NextResponse.json(
      { error: 'Failed to load entity study totals.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
