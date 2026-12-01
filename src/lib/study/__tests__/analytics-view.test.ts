import { describe, expect, it } from 'vitest';
import type { CalendarDayItem } from '../analytics-service';
import {
  buildCalendarWeeks,
  formatSpotDisplayLabel,
  getHeatLevel,
} from '../analytics-view';

function makeDay(date: string, totalSec = 0): CalendarDayItem {
  return {
    date,
    total_sec: totalSec,
    session_count: totalSec > 0 ? 1 : 0,
    level: totalSec > 0 ? 2 : 0,
  };
}

describe('analytics-view helpers', () => {
  describe('buildCalendarWeeks', () => {
    it('returns empty array for empty input', () => {
      expect(buildCalendarWeeks([])).toEqual([]);
    });

    it('pads leading days to align with Sunday and trailing days to length 7', () => {
      // 2026-12-01 is Tuesday (UTC day = 2)
      const days = [
        makeDay('2026-12-01', 1800),
        makeDay('2026-12-02', 3600),
        makeDay('2026-12-03', 0),
        makeDay('2026-12-04', 900),
        makeDay('2026-12-05', 0),
        makeDay('2026-12-06', 7200),
      ];

      const weeks = buildCalendarWeeks(days);
      expect(weeks).toHaveLength(2);
      expect(weeks[0]).toHaveLength(7);
      expect(weeks[1]).toHaveLength(7);

      expect(weeks[0][0]).toBeNull();
      expect(weeks[0][1]).toBeNull();
      expect(weeks[0][2]?.date).toBe('2026-12-01');
      expect(weeks[0][6]?.date).toBe('2026-12-05');

      expect(weeks[1][0]?.date).toBe('2026-12-06');
      expect(weeks[1].slice(1)).toEqual([null, null, null, null, null, null]);
    });

    it('creates no leading nulls when starting on Sunday', () => {
      // 2026-11-29 is Sunday (UTC day = 0)
      const days = Array.from({ length: 7 }, (_, i) => {
        const d = i === 0 ? '2026-11-29' : i === 1 ? '2026-11-30' : `2026-12-0${i - 1}`;
        return makeDay(d, i * 600);
      });

      const weeks = buildCalendarWeeks(days);
      expect(weeks).toHaveLength(1);
      expect(weeks[0].every((cell) => cell !== null)).toBe(true);
      expect(weeks[0][0]?.date).toBe('2026-11-29');
      expect(weeks[0][6]?.date).toBe('2026-12-05');
    });
  });

  describe('getHeatLevel', () => {
    it('returns 0 when sec or maxSec is non-positive', () => {
      expect(getHeatLevel(0, 3600)).toBe(0);
      expect(getHeatLevel(-10, 3600)).toBe(0);
      expect(getHeatLevel(1800, 0)).toBe(0);
      expect(getHeatLevel(1800, -100)).toBe(0);
    });

    it('maps ratio thresholds accurately', () => {
      expect(getHeatLevel(24, 100)).toBe(1);
      expect(getHeatLevel(25, 100)).toBe(2);
      expect(getHeatLevel(49, 100)).toBe(2);
      expect(getHeatLevel(50, 100)).toBe(3);
      expect(getHeatLevel(74, 100)).toBe(3);
      expect(getHeatLevel(75, 100)).toBe(4);
      expect(getHeatLevel(100, 100)).toBe(4);
    });
  });

  describe('formatSpotDisplayLabel', () => {
    it('returns original spot label when LT mask is off', () => {
      expect(formatSpotDisplayLabel('自宅デスク', 0, false)).toBe('自宅デスク');
      expect(formatSpotDisplayLabel('大学図書館', 1, false)).toBe('大学図書館');
    });

    it('masks spot label with numbered placeholder when LT mask is on', () => {
      expect(formatSpotDisplayLabel('自宅デスク', 0, true)).toBe('スポット #1');
      expect(formatSpotDisplayLabel('大学図書館', 1, true)).toBe('スポット #2');
    });
  });
});
