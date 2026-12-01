import type { CalendarDayItem } from './analytics-service';

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

/**
 * Splits a chronological array of calendar days into Sunday-first 7-day week columns,
 * padding leading and trailing slots with null.
 */
export function buildCalendarWeeks(
  calendar: CalendarDayItem[]
): Array<Array<CalendarDayItem | null>> {
  if (calendar.length === 0) return [];

  const first = calendar[0];
  const [year, month, day] = first.date.split('-').map(Number);
  const startDow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

  const padded: Array<CalendarDayItem | null> = [
    ...Array<null>(startDow).fill(null),
    ...calendar,
  ];

  const weeks: Array<Array<CalendarDayItem | null>> = [];
  for (let i = 0; i < padded.length; i += 7) {
    const slice = padded.slice(i, i + 7);
    while (slice.length < 7) {
      slice.push(null);
    }
    weeks.push(slice);
  }
  return weeks;
}

/**
 * Maps a cell duration against the matrix maximum into a 0..4 intensity level.
 */
export function getHeatLevel(sec: number, maxSec: number): HeatLevel {
  if (sec <= 0 || maxSec <= 0) return 0;
  const ratio = sec / maxSec;
  if (ratio < 0.25) return 1;
  if (ratio < 0.5) return 2;
  if (ratio < 0.75) return 3;
  return 4;
}

/**
 * Masks spot names when LT mask mode is active so personal locations are not shown.
 */
export function formatSpotDisplayLabel(
  label: string,
  index: number,
  ltMasked: boolean
): string {
  if (ltMasked) {
    return `スポット #${index + 1}`;
  }
  return label;
}
