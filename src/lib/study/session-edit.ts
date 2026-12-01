import { isoToJstDatetimeLocal, jstDatetimeLocalToIso } from './datetime-local';
import type { StudySessionDto } from '@/types/study';

export interface SessionEditDraft {
  category_id: string;
  spot_id: string;
  start_local: string;
  end_local: string;
  goal_id: string;
  project_id: string;
  task_id: string;
  memo: string;
  needs_review: boolean;
}

export type BuildPatchResult =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; error: string };

/**
 * Builds a minimal PATCH payload containing only fields actually changed from `original`.
 * - Omits `started_at` / `ended_at` when untouched so sub-minute seconds are preserved.
 * - Omits `spot_id` when untouched so custom or deleted-spot `location_label` values are preserved.
 * - Omits `memo` while `ltMasked` is true so hidden memos are never exposed or overwritten.
 */
export function buildSessionPatchPayload(
  original: StudySessionDto,
  draft: SessionEditDraft,
  options: { ltMasked: boolean }
): BuildPatchResult {
  const payload: Record<string, unknown> = {};

  if (draft.category_id !== original.category_id) {
    payload.category_id = draft.category_id;
  }

  const origSpotId = original.spot_id ?? '';
  if (draft.spot_id !== origSpotId) {
    payload.spot_id = draft.spot_id || null;
  }

  const origStartLocal = isoToJstDatetimeLocal(original.started_at);
  if (draft.start_local !== origStartLocal) {
    const startedIso = jstDatetimeLocalToIso(draft.start_local);
    if (!startedIso) {
      return { ok: false, error: '開始時刻の形式が正しくありません。' };
    }
    payload.started_at = startedIso;
  }

  const origEndLocal = isoToJstDatetimeLocal(original.ended_at);
  if (draft.end_local !== origEndLocal) {
    if (draft.end_local.trim() === '') {
      payload.ended_at = null;
    } else {
      const endedIso = jstDatetimeLocalToIso(draft.end_local);
      if (!endedIso) {
        return { ok: false, error: '終了時刻の形式が正しくありません。' };
      }
      payload.ended_at = endedIso;
    }
  }

  const origGoalId = original.goal_id ?? '';
  if (draft.goal_id !== origGoalId) {
    payload.goal_id = draft.goal_id || null;
  }

  const origProjectId = original.project_id ?? '';
  if (draft.project_id !== origProjectId) {
    payload.project_id = draft.project_id || null;
  }

  const origTaskId = original.task_id ?? '';
  if (draft.task_id !== origTaskId) {
    payload.task_id = draft.task_id || null;
  }

  if (!options.ltMasked) {
    const origMemo = (original.memo ?? '').trim();
    const nextMemo = draft.memo.trim();
    if (nextMemo !== origMemo) {
      payload.memo = nextMemo.length > 0 ? nextMemo : null;
    }
  }

  if (draft.needs_review !== original.needs_review) {
    payload.needs_review = draft.needs_review;
  }

  return { ok: true, payload };
}
