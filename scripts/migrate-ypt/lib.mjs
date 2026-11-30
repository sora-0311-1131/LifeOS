/**
 * Core pure transformation, conflict detection, batching, and verification logic
 * for migrating YPT-for-me data into LifeOS (UUID-preserving, idempotent).
 */

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PAGE_SIZE = 500;
export const INSERT_CHUNK_SIZE = 200;

export function assertValidUuid(value, label = 'user_id') {
  if (typeof value !== 'string' || !UUID_REGEX.test(value.trim())) {
    throw new Error(`${label} must be a valid UUID (received: ${String(value)})`);
  }
  return value.trim();
}

export function normalizeUrl(rawUrl) {
  return String(rawUrl ?? '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();
}

/**
 * Safety guard ensuring source (YPT-for-me) and target (LifeOS) are distinct Supabase projects.
 */
export function assertDistinctSupabaseProjects(sourceUrl, targetUrl) {
  const src = normalizeUrl(sourceUrl);
  const dst = normalizeUrl(targetUrl);
  if (!src || !dst) {
    throw new Error('Both YPT_SUPABASE_URL and LIFEOS_SUPABASE_URL are required.');
  }
  if (src === dst) {
    throw new Error(
      'Safety guard triggered: source and target Supabase URLs are identical. Aborting.'
    );
  }
}

export function transformSettingsRow(src, userId) {
  return {
    user_id: userId,
    day_boundary_hour: src.day_boundary_hour,
    streak_min_minutes: src.streak_min_minutes,
    daily_goal_weekday_min: src.daily_goal_weekday_min,
    daily_goal_weekend_min: src.daily_goal_weekend_min,
    long_session_warn_min: src.long_session_warn_min,
    univ_periods: src.univ_periods,
    updated_at: src.updated_at,
  };
}

export function transformCategoryRow(src, userId) {
  return {
    id: src.id,
    user_id: userId,
    name: src.name,
    color: src.color,
    sort_order: src.sort_order,
    is_archived: src.is_archived,
    created_at: src.created_at,
  };
}

export function transformSpotRow(src, userId) {
  return {
    id: src.id,
    user_id: userId,
    name: src.name,
    spot_group: src.spot_group,
    latitude: src.latitude,
    longitude: src.longitude,
    radius_m: src.radius_m,
    wifi_ssid: src.wifi_ssid ?? null,
    created_at: src.created_at,
  };
}

export function transformSessionRow(src, userId) {
  return {
    id: src.id,
    user_id: userId,
    category_id: src.category_id,
    spot_id: src.spot_id ?? null,
    goal_id: null,
    project_id: null,
    task_id: null,
    location_label: src.location_label ?? 'Other',
    memo: src.memo ?? null,
    tag_id: src.tag_id ?? null,
    wifi_ssid: src.wifi_ssid ?? null,
    latitude: src.latitude ?? null,
    longitude: src.longitude ?? null,
    weather_code: src.weather_code ?? null,
    temperature_c: src.temperature_c ?? null,
    pressure_hpa: src.pressure_hpa ?? null,
    pressure_diff_3h: src.pressure_diff_3h ?? null,
    pressure_diff_6h: src.pressure_diff_6h ?? null,
    day_type: src.day_type ?? null,
    univ_period: src.univ_period ?? null,
    needs_review: Boolean(src.needs_review),
    start_event_id: src.start_event_id ?? null,
    stop_event_id: src.stop_event_id ?? null,
    started_at: src.started_at,
    ended_at: src.ended_at ?? null,
    duration_sec: src.duration_sec ?? null,
    created_at: src.created_at,
  };
}

export function chunkArray(items, chunkSize = INSERT_CHUNK_SIZE) {
  const chunks = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Detects potential unique-constraint conflicts on the target DB before writing:
 * - Same (user_id, name) on categories/spots with a different UUID
 * - Active session conflict (ended_at IS NULL) with a different UUID
 */
export function detectMigrationConflicts(source, target) {
  const warnings = [];

  const targetCatByName = new Map(target.categories.map((c) => [c.name, c.id]));
  for (const cat of source.categories) {
    const existingId = targetCatByName.get(cat.name);
    if (existingId && existingId !== cat.id) {
      warnings.push(
        `Category name conflict: "${cat.name}" exists in target with different id (${existingId} vs source ${cat.id})`
      );
    }
  }

  const targetSpotByName = new Map(target.spots.map((s) => [s.name, s.id]));
  for (const spot of source.spots) {
    const existingId = targetSpotByName.get(spot.name);
    if (existingId && existingId !== spot.id) {
      warnings.push(
        `Spot name conflict: "${spot.name}" exists in target with different id (${existingId} vs source ${spot.id})`
      );
    }
  }

  const sourceActive = source.sessions.find((s) => s.ended_at === null);
  const targetActive = target.sessions.find((s) => s.ended_at === null);
  if (sourceActive && targetActive && sourceActive.id !== targetActive.id) {
    warnings.push(
      `Active session conflict: target has active session ${targetActive.id}, source has active session ${sourceActive.id}`
    );
  }

  return warnings;
}

/**
 * Computes summary metrics for reconciliation between source and target datasets.
 */
export function computeDatasetMetrics(dataset) {
  const sessions = dataset.sessions ?? [];
  let completedSessions = 0;
  let activeSessions = 0;
  let totalDurationSec = 0;
  let earliestStartedAt = null;
  let latestStartedAt = null;

  for (const s of sessions) {
    if (s.ended_at === null || s.ended_at === undefined) {
      activeSessions += 1;
    } else {
      completedSessions += 1;
    }
    if (typeof s.duration_sec === 'number' && Number.isFinite(s.duration_sec)) {
      totalDurationSec += s.duration_sec;
    }
    if (typeof s.started_at === 'string') {
      const ts = new Date(s.started_at).getTime();
      if (!Number.isNaN(ts)) {
        if (earliestStartedAt === null || ts < new Date(earliestStartedAt).getTime()) {
          earliestStartedAt = new Date(ts).toISOString();
        }
        if (latestStartedAt === null || ts > new Date(latestStartedAt).getTime()) {
          latestStartedAt = new Date(ts).toISOString();
        }
      }
    }
  }

  return {
    settings_count: (dataset.settings ?? []).length,
    categories_count: (dataset.categories ?? []).length,
    spots_count: (dataset.spots ?? []).length,
    sessions_count: sessions.length,
    completed_sessions_count: completedSessions,
    active_sessions_count: activeSessions,
    total_duration_sec: totalDurationSec,
    earliest_started_at: earliestStartedAt,
    latest_started_at: latestStartedAt,
  };
}

/**
 * Finds IDs present in `sourceRows` that are missing from `targetRows`.
 */
export function findMissingIds(sourceRows, targetRows) {
  const targetIds = new Set(targetRows.map((r) => r.id));
  return sourceRows.filter((r) => !targetIds.has(r.id)).map((r) => r.id);
}

/**
 * Compares source vs target metrics and UUID completeness.
 * Target may have extra rows created in LifeOS after cutover, so `allowTargetSuperset`
 * controls whether exact equality or superset verification is required.
 */
export function compareDatasets(source, target, options = {}) {
  const { allowTargetSuperset = false } = options;
  const srcMetrics = computeDatasetMetrics(source);
  const dstMetrics = computeDatasetMetrics(target);
  const diffs = [];

  const missingCategoryIds = findMissingIds(source.categories, target.categories);
  const missingSpotIds = findMissingIds(source.spots, target.spots);
  const missingSessionIds = findMissingIds(source.sessions, target.sessions);

  if (missingCategoryIds.length > 0) {
    diffs.push(`Missing ${missingCategoryIds.length} category IDs in target.`);
  }
  if (missingSpotIds.length > 0) {
    diffs.push(`Missing ${missingSpotIds.length} spot IDs in target.`);
  }
  if (missingSessionIds.length > 0) {
    diffs.push(`Missing ${missingSessionIds.length} session IDs in target.`);
  }

  if (srcMetrics.settings_count > 0 && dstMetrics.settings_count === 0) {
    diffs.push('Missing study_settings row in target.');
  }

  if (!allowTargetSuperset) {
    const exactFields = [
      'categories_count',
      'spots_count',
      'sessions_count',
      'completed_sessions_count',
      'active_sessions_count',
      'total_duration_sec',
      'earliest_started_at',
      'latest_started_at',
    ];
    for (const field of exactFields) {
      if (srcMetrics[field] !== dstMetrics[field]) {
        diffs.push(
          `Mismatch on ${field}: source=${String(srcMetrics[field])} vs target=${String(dstMetrics[field])}`
        );
      }
    }
  } else {
    // Compare duration_sec for migrated UUIDs specifically
    const targetById = new Map(target.sessions.map((s) => [s.id, s]));
    for (const srcSession of source.sessions) {
      const dstSession = targetById.get(srcSession.id);
      if (dstSession && (dstSession.duration_sec ?? null) !== (srcSession.duration_sec ?? null)) {
        diffs.push(
          `duration_sec mismatch for session ${srcSession.id}: source=${String(srcSession.duration_sec)} vs target=${String(dstSession.duration_sec)}`
        );
      }
    }
  }

  return {
    matched: diffs.length === 0,
    diffs,
    source_metrics: srcMetrics,
    target_metrics: dstMetrics,
    missing_ids: {
      categories: missingCategoryIds,
      spots: missingSpotIds,
      sessions: missingSessionIds,
    },
  };
}

/**
 * Paginated read helper (strictly SELECT-only) using keyset pagination on `id`.
 */
export async function fetchAllById(supabase, table, { userId = null } = {}) {
  const all = [];
  let lastId = null;

  while (true) {
    let query = supabase
      .from(table)
      .select('*')
      .order('id', { ascending: true })
      .limit(PAGE_SIZE);

    if (userId) {
      query = query.eq('user_id', userId);
    }
    if (lastId !== null) {
      query = query.gt('id', lastId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error(`Failed to fetch ${table}: ${error.message}`);
    }

    const batch = data ?? [];
    if (batch.length === 0) {
      break;
    }

    all.push(...batch);
    lastId = batch[batch.length - 1].id;
    if (batch.length < PAGE_SIZE) {
      break;
    }
  }

  return all;
}

export async function loadYptSourceDataset(sourceClient) {
  const [settingsRes, categories, spots, sessions] = await Promise.all([
    sourceClient.from('app_settings').select('*'),
    fetchAllById(sourceClient, 'categories'),
    fetchAllById(sourceClient, 'spots'),
    fetchAllById(sourceClient, 'study_sessions'),
  ]);

  if (settingsRes.error) {
    throw new Error(`Failed to fetch app_settings: ${settingsRes.error.message}`);
  }

  return {
    settings: settingsRes.data ?? [],
    categories,
    spots,
    sessions,
  };
}

export async function loadLifeOsTargetDataset(targetClient, userId) {
  const [settingsRes, categories, spots, sessions] = await Promise.all([
    targetClient.from('study_settings').select('*').eq('user_id', userId),
    fetchAllById(targetClient, 'study_categories', { userId }),
    fetchAllById(targetClient, 'study_spots', { userId }),
    fetchAllById(targetClient, 'study_sessions', { userId }),
  ]);

  if (settingsRes.error) {
    throw new Error(`Failed to fetch study_settings: ${settingsRes.error.message}`);
  }

  return {
    settings: settingsRes.data ?? [],
    categories,
    spots,
    sessions,
  };
}
