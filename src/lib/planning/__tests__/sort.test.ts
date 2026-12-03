import { describe, expect, it } from 'vitest';
import {
  compareByDeadlinePriorityTitleId,
  compareEventsByDateAsc,
  comparePeriodsByStartDateDesc,
  type DeadlinePrioritySortable,
} from '../sort';

function item(overrides: Partial<DeadlinePrioritySortable> = {}): DeadlinePrioritySortable {
  return {
    id: '1',
    title: 'Task',
    deadline: null,
    priority: null,
    ...overrides,
  };
}

describe('compareByDeadlinePriorityTitleId', () => {
  it('sorts by deadline asc (null last), priority P0/P1/P2 (null last), title (ja), and id', () => {
    const rows = [
      item({ id: 'no-dl-p0', title: 'A', deadline: null, priority: 'P0' }),
      item({ id: 'late-p0', title: 'A', deadline: '2026-12-20', priority: 'P0' }),
      item({ id: 'soon-null-p', title: 'A', deadline: '2026-12-05', priority: null }),
      item({ id: 'soon-p2', title: 'A', deadline: '2026-12-05', priority: 'P2' }),
      item({ id: 'soon-p1', title: 'A', deadline: '2026-12-05', priority: 'P1' }),
      item({ id: 'soon-p0-b', title: 'B', deadline: '2026-12-05', priority: 'P0' }),
      item({ id: 'soon-p0-a-2', title: 'A', deadline: '2026-12-05', priority: 'P0' }),
      item({ id: 'soon-p0-a-1', title: 'A', deadline: '2026-12-05', priority: 'P0' }),
    ];

    const sorted = [...rows].sort(compareByDeadlinePriorityTitleId);

    expect(sorted.map((r) => r.id)).toEqual([
      'soon-p0-a-1',
      'soon-p0-a-2',
      'soon-p0-b',
      'soon-p1',
      'soon-p2',
      'soon-null-p',
      'late-p0',
      'no-dl-p0',
    ]);
  });

  it.each(['toString', 'constructor', '__proto__', 'hasOwnProperty', 'urgent'])(
    'treats unknown or Object.prototype priority (%s) as lowest priority after P2',
    (priority) => {
      const sorted = [
        item({ id: 'unknown', priority }),
        item({ id: 'p2', priority: 'P2' }),
        item({ id: 'none', priority: null }),
      ].sort(compareByDeadlinePriorityTitleId);

      expect(sorted.map((r) => r.id)).toEqual(['p2', 'none', 'unknown']);
    }
  );
});

describe('comparePeriodsByStartDateDesc', () => {
  it('sorts periods by start_date descending with id tie-breaker', () => {
    const periods = [
      { id: 'b', start_date: '2026-01-01' },
      { id: 'c', start_date: '2026-06-01' },
      { id: 'a', start_date: '2026-01-01' },
    ];

    expect([...periods].sort(comparePeriodsByStartDateDesc).map((p) => p.id)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });
});

describe('compareEventsByDateAsc', () => {
  it('sorts events by date ascending, then title, then id', () => {
    const events = [
      { id: '3', title: 'B', date: '2026-12-05' },
      { id: '2', title: 'A', date: '2026-12-05' },
      { id: '1', title: 'A', date: '2026-12-05' },
      { id: '0', title: 'Z', date: '2026-12-01' },
    ];

    expect([...events].sort(compareEventsByDateAsc).map((e) => e.id)).toEqual([
      '0',
      '1',
      '2',
      '3',
    ]);
  });
});
