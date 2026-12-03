import type { SupabaseClient } from '@supabase/supabase-js';
import { isValidUuid } from './validation';

/**
 * Ownership verification helpers for Service Role planning operations.
 * Spec: docs/planning-api/spec.md §6, §9.
 */

export type PlanningReferenceTable = 'periods' | 'goals' | 'projects';

export type VerifyOwnedReferenceResult =
  | { ok: true; exists: boolean }
  | { ok: false; internalError: true };

/**
 * Verifies that `id` exists in `table` and belongs to `userId`.
 *
 * - Missing records and records owned by another user both return `{ ok: true, exists: false }`
 *   so callers return 400 Bad Request without leaking cross-user existence.
 * - Database errors return `{ ok: false, internalError: true }` without any DB detail.
 */
export async function verifyOwnedReference(
  supabase: SupabaseClient,
  table: PlanningReferenceTable,
  id: string,
  userId: string
): Promise<VerifyOwnedReferenceResult> {
  if (!userId) {
    return { ok: false, internalError: true };
  }

  if (!isValidUuid(id)) {
    return { ok: true, exists: false };
  }

  const { data, error } = await supabase
    .from(table)
    .select('id')
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    return { ok: false, internalError: true };
  }

  return { ok: true, exists: Boolean(data && typeof data.id === 'string') };
}
