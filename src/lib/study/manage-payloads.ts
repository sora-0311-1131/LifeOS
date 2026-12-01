import type {
  SpotGroup,
  StudyCategoryRow,
  StudySpotRow,
  UnivPeriod,
} from '@/types/study';
import { parseSpotWifiSsids } from './geo';

export interface CategoryEditDraft {
  name: string;
  color: string;
  sort_order: number;
}

export interface SpotEditDraft {
  name: string;
  spot_group: SpotGroup;
  latitude: number | null;
  longitude: number | null;
  radius_m: number;
  wifi_ssid: string | null;
}

export interface StudySettingsDraft {
  day_boundary_hour: number;
  streak_min_minutes: number;
  daily_goal_weekday_min: number;
  daily_goal_weekend_min: number;
  long_session_warn_min: number;
  univ_periods: UnivPeriod[];
}

export type CategoryPatchPayload = { id: string } & Partial<CategoryEditDraft>;

export type SpotPatchPayload = { id: string } & Partial<{
  name: string;
  spot_group: SpotGroup;
  latitude: number;
  longitude: number;
  radius_m: number;
  wifi_ssid: string | null;
}>;

export type SettingsPatchPayload = Partial<StudySettingsDraft>;

/**
 * Builds a minimal PATCH payload for `study_categories`, returning null when unchanged.
 */
export function buildCategoryPatchPayload(
  original: StudyCategoryRow,
  draft: CategoryEditDraft
): CategoryPatchPayload | null {
  const updates: Partial<CategoryEditDraft> = {};
  const trimmedName = draft.name.trim();

  if (trimmedName !== original.name) {
    updates.name = trimmedName;
  }
  if (draft.color !== original.color) {
    updates.color = draft.color;
  }
  if (draft.sort_order !== original.sort_order) {
    updates.sort_order = draft.sort_order;
  }

  if (Object.keys(updates).length === 0) {
    return null;
  }
  return { id: original.id, ...updates };
}

/**
 * Builds a minimal PATCH payload for `study_spots`, returning null when unchanged.
 * While `ltMasked` is true, spot name, location coordinates, and Wi-Fi SSID are never sent so hidden values stay intact.
 * When either coordinate changes (and not masked), both `latitude` and `longitude` are included together.
 */
export function buildSpotPatchPayload(
  original: StudySpotRow,
  draft: SpotEditDraft,
  options: { ltMasked: boolean }
): SpotPatchPayload | null {
  const updates: Omit<SpotPatchPayload, 'id'> = {};

  if (draft.spot_group !== original.spot_group) {
    updates.spot_group = draft.spot_group;
  }
  if (draft.radius_m !== original.radius_m) {
    updates.radius_m = draft.radius_m;
  }

  if (!options.ltMasked) {
    const trimmedName = draft.name.trim();
    if (trimmedName !== original.name) {
      updates.name = trimmedName;
    }

    if (
      draft.latitude !== null &&
      draft.longitude !== null &&
      (draft.latitude !== original.latitude || draft.longitude !== original.longitude)
    ) {
      updates.latitude = draft.latitude;
      updates.longitude = draft.longitude;
    }

    const origWifi = original.wifi_ssid?.trim() || null;
    const draftWifi = draft.wifi_ssid?.trim() || null;
    if (draftWifi !== origWifi) {
      updates.wifi_ssid = draftWifi;
    }
  }

  if (Object.keys(updates).length === 0) {
    return null;
  }
  return { id: original.id, ...updates };
}

function areUnivPeriodsEqual(a: UnivPeriod[], b: UnivPeriod[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].key !== b[i].key ||
      a[i].label !== b[i].label ||
      a[i].start !== b[i].start ||
      a[i].end !== b[i].end
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Builds a minimal PATCH payload for `study_settings`, returning null when unchanged.
 */
export function buildSettingsPatchPayload(
  original: StudySettingsDraft,
  draft: StudySettingsDraft
): SettingsPatchPayload | null {
  const updates: SettingsPatchPayload = {};

  if (draft.day_boundary_hour !== original.day_boundary_hour) {
    updates.day_boundary_hour = draft.day_boundary_hour;
  }
  if (draft.streak_min_minutes !== original.streak_min_minutes) {
    updates.streak_min_minutes = draft.streak_min_minutes;
  }
  if (draft.daily_goal_weekday_min !== original.daily_goal_weekday_min) {
    updates.daily_goal_weekday_min = draft.daily_goal_weekday_min;
  }
  if (draft.daily_goal_weekend_min !== original.daily_goal_weekend_min) {
    updates.daily_goal_weekend_min = draft.daily_goal_weekend_min;
  }
  if (draft.long_session_warn_min !== original.long_session_warn_min) {
    updates.long_session_warn_min = draft.long_session_warn_min;
  }
  if (!areUnivPeriodsEqual(original.univ_periods, draft.univ_periods)) {
    updates.univ_periods = draft.univ_periods;
  }

  if (Object.keys(updates).length === 0) {
    return null;
  }
  return updates;
}

/**
 * Appends a Wi-Fi SSID to a spot's comma-separated list without creating duplicates.
 */
export function appendWifiSsid(existingCsv: string | null, ssid: string): string {
  const current = parseSpotWifiSsids(existingCsv);
  const trimmed = ssid.trim();
  if (!trimmed || current.includes(trimmed)) {
    return current.join(', ');
  }
  return [...current, trimmed].join(', ');
}
