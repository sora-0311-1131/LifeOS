import { describe, expect, it } from 'vitest';
import type { StudySessionDto } from '@/types/study';
import { isoToJstDatetimeLocal } from '../datetime-local';
import { buildSessionPatchPayload, type SessionEditDraft } from '../session-edit';

function makeSession(overrides: Partial<StudySessionDto> = {}): StudySessionDto {
  return {
    id: 'sess-1',
    category_id: 'cat-1',
    category_name: '英語',
    category_color: '#8B5CF6',
    spot_id: null,
    goal_id: null,
    project_id: null,
    task_id: null,
    location_label: '実家',
    memo: '元のメモ',
    tag_id: null,
    wifi_ssid: 'HomeWiFi',
    latitude: 35.0,
    longitude: 135.7,
    weather_code: 0,
    temperature_c: 18,
    pressure_hpa: 1013,
    pressure_diff_3h: 0,
    pressure_diff_6h: 0,
    day_type: 'weekday',
    univ_period: 'period_1',
    needs_review: false,
    start_event_id: null,
    stop_event_id: null,
    started_at: '2026-11-26T23:10:13.000Z', // 08:10:13 JST
    ended_at: '2026-11-27T01:14:19.000Z', // 10:14:19 JST
    duration_sec: 7446,
    created_at: '2026-11-26T23:10:13.000Z',
    ...overrides,
  };
}

function makeDraftFrom(s: StudySessionDto, overrides: Partial<SessionEditDraft> = {}): SessionEditDraft {
  return {
    category_id: s.category_id,
    spot_id: s.spot_id ?? '',
    start_local: isoToJstDatetimeLocal(s.started_at),
    end_local: isoToJstDatetimeLocal(s.ended_at),
    goal_id: s.goal_id ?? '',
    project_id: s.project_id ?? '',
    task_id: s.task_id ?? '',
    memo: s.memo ?? '',
    needs_review: s.needs_review,
    ...overrides,
  };
}

describe('buildSessionPatchPayload', () => {
  it('omits started_at, ended_at, and spot_id when only memo changes (preserves seconds and custom location_label)', () => {
    const orig = makeSession();
    const draft = makeDraftFrom(orig, { memo: '修正後のメモ' });

    const res = buildSessionPatchPayload(orig, draft, { ltMasked: false });
    expect(res).toEqual({
      ok: true,
      payload: { memo: '修正後のメモ' },
    });
  });

  it('never includes memo when ltMasked is true', () => {
    const orig = makeSession({ memo: '秘密のメモ' });
    const draft = makeDraftFrom(orig, { memo: '', needs_review: true });

    const res = buildSessionPatchPayload(orig, draft, { ltMasked: true });
    expect(res).toEqual({
      ok: true,
      payload: { needs_review: true },
    });
  });

  it('includes started_at / ended_at / spot_id only when actually modified', () => {
    const orig = makeSession({ spot_id: null });
    const draft = makeDraftFrom(orig, {
      spot_id: 'spot-2',
      end_local: '2026-11-27T10:30',
    });

    const res = buildSessionPatchPayload(orig, draft, { ltMasked: false });
    expect(res).toEqual({
      ok: true,
      payload: {
        spot_id: 'spot-2',
        ended_at: '2026-11-27T01:30:00.000Z',
      },
    });
  });

  it('returns empty payload when nothing changed', () => {
    const orig = makeSession();
    const draft = makeDraftFrom(orig);

    const res = buildSessionPatchPayload(orig, draft, { ltMasked: false });
    expect(res).toEqual({ ok: true, payload: {} });
  });
});
