import { describe, expect, it } from 'vitest';
import {
  assertDistinctSupabaseProjects,
  assertValidUuid,
  compareDatasets,
  computeDatasetMetrics,
  detectMigrationConflicts,
  findMissingIds,
  transformCategoryRow,
  transformSessionRow,
  transformSettingsRow,
  transformSpotRow,
} from '../../../../scripts/migrate-ypt/lib.mjs';

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('YPT-for-me migration helpers', () => {
  it('validates UUID and rejects identical source/target URLs', () => {
    expect(assertValidUuid(USER_ID)).toBe(USER_ID);
    expect(() => assertValidUuid('not-a-uuid')).toThrow();

    expect(() =>
      assertDistinctSupabaseProjects(
        'https://old.supabase.co/',
        'https://new.supabase.co'
      )
    ).not.toThrow();

    expect(() =>
      assertDistinctSupabaseProjects(
        'https://same.supabase.co/',
        'https://same.supabase.co'
      )
    ).toThrow(/identical/i);
  });

  it('transforms settings, categories, spots, and sessions preserving UUIDs and attaching user_id', () => {
    const settings = transformSettingsRow(
      {
        id: 1,
        day_boundary_hour: 4,
        streak_min_minutes: 30,
        daily_goal_weekday_min: 180,
        daily_goal_weekend_min: 360,
        long_session_warn_min: 360,
        univ_periods: [{ key: 'morning', label: '朝', start: '04:00', end: '08:50' }],
        updated_at: '2026-11-26T00:00:00.000Z',
      },
      USER_ID
    );
    expect(settings.user_id).toBe(USER_ID);
    expect('id' in settings).toBe(false);

    const cat = transformCategoryRow(
      {
        id: 'cat-uuid',
        name: '英語',
        color: '#8B5CF6',
        sort_order: 1,
        is_archived: false,
        created_at: '2026-11-25T00:00:00.000Z',
      },
      USER_ID
    );
    expect(cat).toMatchObject({ id: 'cat-uuid', user_id: USER_ID, name: '英語' });

    const spot = transformSpotRow(
      {
        id: 'spot-uuid',
        name: '自宅',
        spot_group: 'Home',
        latitude: 35.0,
        longitude: 135.7,
        radius_m: 50,
        wifi_ssid: 'HomeWiFi',
        created_at: '2026-11-25T00:00:00.000Z',
      },
      USER_ID
    );
    expect(spot).toMatchObject({ id: 'spot-uuid', user_id: USER_ID, wifi_ssid: 'HomeWiFi' });

    const session = transformSessionRow(
      {
        id: 'sess-uuid',
        category_id: 'cat-uuid',
        spot_id: 'spot-uuid',
        location_label: '自宅',
        memo: 'TOEIC',
        tag_id: 'nfc-1',
        wifi_ssid: 'HomeWiFi',
        latitude: 35.0,
        longitude: 135.7,
        weather_code: 0,
        temperature_c: 18.5,
        pressure_hpa: 1013.2,
        pressure_diff_3h: -0.5,
        pressure_diff_6h: -1.2,
        day_type: 'weekday',
        univ_period: 'period_1',
        needs_review: false,
        start_event_id: 'evt-start-1',
        stop_event_id: 'evt-stop-1',
        started_at: '2026-11-26T00:00:00.000Z',
        ended_at: '2026-11-26T01:00:00.000Z',
        duration_sec: 3600,
        created_at: '2026-11-26T00:00:00.000Z',
      },
      USER_ID
    );
    expect(session).toMatchObject({
      id: 'sess-uuid',
      user_id: USER_ID,
      goal_id: null,
      project_id: null,
      task_id: null,
      start_event_id: 'evt-start-1',
      stop_event_id: 'evt-stop-1',
      duration_sec: 3600,
    });
  });

  it('detects name conflicts and active session conflicts before writing', () => {
    const warnings = detectMigrationConflicts(
      {
        categories: [{ id: 'cat-a', name: '英語' }],
        spots: [{ id: 'spot-a', name: '自宅' }],
        sessions: [{ id: 'sess-a', ended_at: null }],
      },
      {
        categories: [{ id: 'cat-other', name: '英語' }],
        spots: [{ id: 'spot-a', name: '自宅' }],
        sessions: [{ id: 'sess-other', ended_at: null }],
      }
    );
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('Category name conflict');
    expect(warnings[1]).toContain('Active session conflict');
  });

  it('reconciles datasets accurately and flags missing IDs or duration mismatches', () => {
    const baseDataset = {
      settings: [{ user_id: USER_ID }],
      categories: [{ id: 'c1', name: '英語' }],
      spots: [{ id: 'sp1', name: '自宅' }],
      sessions: [
        {
          id: 's1',
          started_at: '2026-11-25T00:00:00.000Z',
          ended_at: '2026-11-25T01:00:00.000Z',
          duration_sec: 3600,
        },
        {
          id: 's2',
          started_at: '2026-11-26T00:00:00.000Z',
          ended_at: '2026-11-26T00:30:00.000Z',
          duration_sec: 1800,
        },
      ],
    };

    const metrics = computeDatasetMetrics(baseDataset);
    expect(metrics).toEqual({
      settings_count: 1,
      categories_count: 1,
      spots_count: 1,
      sessions_count: 2,
      completed_sessions_count: 2,
      active_sessions_count: 0,
      total_duration_sec: 5400,
      earliest_started_at: '2026-11-25T00:00:00.000Z',
      latest_started_at: '2026-11-26T00:00:00.000Z',
    });

    const exactOk = compareDatasets(baseDataset, baseDataset);
    expect(exactOk.matched).toBe(true);

    const missingOne = {
      ...baseDataset,
      sessions: [baseDataset.sessions[0]],
    };
    expect(findMissingIds(baseDataset.sessions, missingOne.sessions)).toEqual(['s2']);
    const mismatch = compareDatasets(baseDataset, missingOne);
    expect(mismatch.matched).toBe(false);
    expect(mismatch.diffs.length).toBeGreaterThan(0);

    const superset = {
      ...baseDataset,
      sessions: [
        ...baseDataset.sessions,
        {
          id: 's3-lifeos',
          started_at: '2026-11-27T00:00:00.000Z',
          ended_at: '2026-11-27T00:15:00.000Z',
          duration_sec: 900,
        },
      ],
    };
    expect(compareDatasets(baseDataset, superset).matched).toBe(false);
    expect(compareDatasets(baseDataset, superset, { allowTargetSuperset: true }).matched).toBe(
      true
    );
  });
});
