import { NextResponse } from 'next/server';
import { isValidHexColor, parseJsonObject } from '@/lib/study/admin-validation';
import {
  authErrorResponse,
  getStudySupabaseClient,
  resolveStudyAuth,
} from '@/lib/study/auth';
import { parseOptionalString } from '@/lib/study/study-service';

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
  const { data, error } = await supabase
    .from('study_categories')
    .select('*')
    .eq('user_id', auth.userId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: 'Failed to load categories.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ categories: data ?? [] }, { status: 200, headers: NO_STORE_HEADERS });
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

  const color = body.color ?? '#3B82F6';
  if (!isValidHexColor(color)) {
    return NextResponse.json(
      { error: 'color must be a valid #RRGGBB hex string.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let sortOrder = 0;
  if (body.sort_order !== undefined) {
    if (typeof body.sort_order !== 'number' || !Number.isInteger(body.sort_order)) {
      return NextResponse.json(
        { error: 'sort_order must be an integer.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    sortOrder = body.sort_order;
  }

  const supabase = await getStudySupabaseClient(auth);
  const { data, error } = await supabase
    .from('study_categories')
    .insert({ user_id: auth.userId, name, color, sort_order: sortOrder })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json(
        { error: 'Category name already exists.' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: 'Failed to create category.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ category: data }, { status: 201, headers: NO_STORE_HEADERS });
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
  if (body.color !== undefined) {
    if (!isValidHexColor(body.color)) {
      return NextResponse.json(
        { error: 'color must be a valid #RRGGBB hex string.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.color = body.color;
  }
  if (body.sort_order !== undefined) {
    if (typeof body.sort_order !== 'number' || !Number.isInteger(body.sort_order)) {
      return NextResponse.json(
        { error: 'sort_order must be an integer.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.sort_order = body.sort_order;
  }
  if (body.is_archived !== undefined) {
    if (typeof body.is_archived !== 'boolean') {
      return NextResponse.json(
        { error: 'is_archived must be a boolean.' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.is_archived = body.is_archived;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: 'No updatable fields provided.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const supabase = await getStudySupabaseClient(auth);
  const { data, error } = await supabase
    .from('study_categories')
    .update(updates)
    .eq('id', id)
    .eq('user_id', auth.userId)
    .select('*')
    .maybeSingle();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json(
        { error: 'Category name already exists.' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: 'Failed to update category.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!data) {
    return NextResponse.json(
      { error: 'Category not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ category: data }, { status: 200, headers: NO_STORE_HEADERS });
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
    .from('study_categories')
    .delete()
    .eq('id', id)
    .eq('user_id', auth.userId)
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === '23503') {
      return NextResponse.json(
        {
          error:
            'Category is referenced by existing study sessions. Archive it (is_archived = true) instead.',
        },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: 'Failed to delete category.' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (!deleted) {
    return NextResponse.json(
      { error: 'Category not found.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json({ deleted_id: deleted.id }, { status: 200, headers: NO_STORE_HEADERS });
}
