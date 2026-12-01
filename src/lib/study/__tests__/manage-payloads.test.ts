import { describe, expect, it } from 'vitest';
import type { StudyCategoryRow, StudySettingsRow, StudySpotRow } from '@/types/study';
import {
  appendWifiSsid,
  buildCategoryPatchPayload,
  buildSettingsPatchPayload,
  buildSpotPatchPayload,
} from '../manage-payloads';

const BASE_CATEGORY: StudyCategoryRow = {
  id: 'cat-1',
  user_id: 'user-1',
  name: '数学',
  color: '#3B82F6',
  sort_order: 1,
  is_archived: false,
  created_at: '2026-11-01T00:00:00Z',
};

const BASE_SPOT: StudySpotRow = {
  id: 'spot-1',
  user_id: 'user-1',
  name: '自宅デスク',
  spot_group: 'Home',
  latitude: 35.0262,
  longitude: 135.7808,
  radius_m: 50,
  wifi_ssid: 'Home-5G',
  created_at: '2026-11-01T00:00:00Z',
};

const BASE_SETTINGS: StudySettingsRow = {
  user_id: 'user-1',
  day_boundary_hour: 4,
  streak_min_minutes: 30,
  daily_goal_weekday_min: 180,
  daily_goal_weekend_min: 360,
  long_session_warn_min: 360,
  univ_periods: [
    { key: 'period_1', label: '1限', start: '08:50', end: '10:20' },
    { key: 'period_2', label: '2限', start: '10:30', end: '12:00' },
  ],
  updated_at: '2026-11-01T00:00:00Z',
};

describe('manage-payloads helpers', () => {
  describe('buildCategoryPatchPayload', () => {
    it('returns null when nothing changed', () => {
      expect(
        buildCategoryPatchPayload(BASE_CATEGORY, {
          name: '数学',
          color: '#3B82F6',
          sort_order: 1,
        })
      ).toBeNull();
    });

    it('sends only name when only name changed', () => {
      expect(
        buildCategoryPatchPayload(BASE_CATEGORY, {
          name: ' 応用数学 ',
          color: '#3B82F6',
          sort_order: 1,
        })
      ).toEqual({
        id: 'cat-1',
        name: '応用数学',
      });
    });

    it('sends color and sort_order when both changed', () => {
      expect(
        buildCategoryPatchPayload(BASE_CATEGORY, {
          name: '数学',
          color: '#10B981',
          sort_order: 3,
        })
      ).toEqual({
        id: 'cat-1',
        color: '#10B981',
        sort_order: 3,
      });
    });
  });

  describe('buildSpotPatchPayload', () => {
    it('returns null when nothing changed', () => {
      expect(
        buildSpotPatchPayload(
          BASE_SPOT,
          {
            name: '自宅デスク',
            spot_group: 'Home',
            latitude: 35.0262,
            longitude: 135.7808,
            radius_m: 50,
            wifi_ssid: 'Home-5G',
          },
          { ltMasked: false }
        )
      ).toBeNull();
    });

    it('includes both latitude and longitude when only longitude changes', () => {
      expect(
        buildSpotPatchPayload(
          BASE_SPOT,
          {
            name: '自宅デスク',
            spot_group: 'Home',
            latitude: 35.0262,
            longitude: 135.79,
            radius_m: 50,
            wifi_ssid: 'Home-5G',
          },
          { ltMasked: false }
        )
      ).toEqual({
        id: 'spot-1',
        latitude: 35.0262,
        longitude: 135.79,
      });
    });

    it('omits name, coordinates, and wifi_ssid when ltMasked is true even if draft values differ', () => {
      expect(
        buildSpotPatchPayload(
          BASE_SPOT,
          {
            name: '',
            spot_group: 'Cafe',
            latitude: 0,
            longitude: 0,
            radius_m: 80,
            wifi_ssid: null,
          },
          { ltMasked: true }
        )
      ).toEqual({
        id: 'spot-1',
        spot_group: 'Cafe',
        radius_m: 80,
      });
    });

    it('returns null under ltMasked when only name differs in draft', () => {
      expect(
        buildSpotPatchPayload(
          BASE_SPOT,
          {
            name: '秘密のスポット名',
            spot_group: 'Home',
            latitude: 35.0262,
            longitude: 135.7808,
            radius_m: 50,
            wifi_ssid: 'Home-5G',
          },
          { ltMasked: true }
        )
      ).toBeNull();
    });

    it('returns null under ltMasked when only name, coordinates, or wifi differ in draft', () => {
      expect(
        buildSpotPatchPayload(
          BASE_SPOT,
          {
            name: '別のスポット名',
            spot_group: 'Home',
            latitude: null,
            longitude: null,
            radius_m: 50,
            wifi_ssid: '',
          },
          { ltMasked: true }
        )
      ).toBeNull();
    });
  });

  describe('buildSettingsPatchPayload', () => {
    it('returns null when nothing changed', () => {
      expect(
        buildSettingsPatchPayload(BASE_SETTINGS, {
          day_boundary_hour: 4,
          streak_min_minutes: 30,
          daily_goal_weekday_min: 180,
          daily_goal_weekend_min: 360,
          long_session_warn_min: 360,
          univ_periods: [
            { key: 'period_1', label: '1限', start: '08:50', end: '10:20' },
            { key: 'period_2', label: '2限', start: '10:30', end: '12:00' },
          ],
        })
      ).toBeNull();
    });

    it('sends only changed scalar fields without univ_periods', () => {
      expect(
        buildSettingsPatchPayload(BASE_SETTINGS, {
          day_boundary_hour: 5,
          streak_min_minutes: 30,
          daily_goal_weekday_min: 240,
          daily_goal_weekend_min: 360,
          long_session_warn_min: 360,
          univ_periods: BASE_SETTINGS.univ_periods.map((p) => ({ ...p })),
        })
      ).toEqual({
        day_boundary_hour: 5,
        daily_goal_weekday_min: 240,
      });
    });

    it('includes univ_periods when a period is edited', () => {
      const nextPeriods = [
        { key: 'period_1', label: '1限', start: '09:00', end: '10:30' },
        { key: 'period_2', label: '2限', start: '10:30', end: '12:00' },
      ];
      expect(
        buildSettingsPatchPayload(BASE_SETTINGS, {
          day_boundary_hour: 4,
          streak_min_minutes: 30,
          daily_goal_weekday_min: 180,
          daily_goal_weekend_min: 360,
          long_session_warn_min: 360,
          univ_periods: nextPeriods,
        })
      ).toEqual({
        univ_periods: nextPeriods,
      });
    });
  });

  describe('appendWifiSsid', () => {
    it('handles empty existing list', () => {
      expect(appendWifiSsid(null, 'Cafe-WiFi')).toBe('Cafe-WiFi');
      expect(appendWifiSsid('   ', ' Cafe-WiFi ')).toBe('Cafe-WiFi');
    });

    it('appends new ssid and avoids duplicates', () => {
      expect(appendWifiSsid('Home-5G, Home-2.4G', 'Home-Guest')).toBe(
        'Home-5G, Home-2.4G, Home-Guest'
      );
      expect(appendWifiSsid('Home-5G, Home-2.4G', 'Home-5G')).toBe('Home-5G, Home-2.4G');
    });
  });
});
