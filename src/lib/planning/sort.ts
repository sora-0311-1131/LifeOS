/**
 * Shared sort comparators for `/api/planning/*` list endpoints.
 * Spec: docs/planning-api/spec.md §5.
 */

// Use a Map (not an object literal) so Object.prototype keys like 'toString' never match.
const PRIORITY_RANK: ReadonlyMap<string, number> = new Map([
  ['P0', 0],
  ['P1', 1],
  ['P2', 2],
]);

function priorityRank(priority: string | null | undefined): number {
  return (priority != null ? PRIORITY_RANK.get(priority) : undefined) ?? Infinity;
}

export interface DeadlinePrioritySortable {
  id: string;
  title: string;
  deadline: string | null;
  priority: string | null;
}

/**
 * Sort order for goals / projects / tasks:
 * `deadline` asc (null last) -> `priority` (`P0` < `P1` < `P2`, null/unknown last)
 * -> `title` (`localeCompare(..., 'ja')`) -> `id`.
 */
export function compareByDeadlinePriorityTitleId(
  a: DeadlinePrioritySortable,
  b: DeadlinePrioritySortable
): number {
  if (a.deadline !== b.deadline) {
    if (a.deadline === null) return 1;
    if (b.deadline === null) return -1;
    return a.deadline < b.deadline ? -1 : 1;
  }

  const pa = priorityRank(a.priority);
  const pb = priorityRank(b.priority);
  if (pa !== pb) return pa < pb ? -1 : 1;

  const byTitle = a.title.localeCompare(b.title, 'ja');
  if (byTitle !== 0) return byTitle;

  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export interface PeriodSortable {
  id: string;
  start_date: string;
}

/**
 * Sort order for periods: `start_date` desc -> `id` asc for determinism.
 */
export function comparePeriodsByStartDateDesc(a: PeriodSortable, b: PeriodSortable): number {
  if (a.start_date !== b.start_date) {
    return a.start_date > b.start_date ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export interface EventSortable {
  id: string;
  title: string;
  date: string;
}

/**
 * Sort order for events: `date` asc -> `title` (`localeCompare(..., 'ja')`) -> `id` asc.
 */
export function compareEventsByDateAsc(a: EventSortable, b: EventSortable): number {
  if (a.date !== b.date) {
    return a.date < b.date ? -1 : 1;
  }
  const byTitle = a.title.localeCompare(b.title, 'ja');
  if (byTitle !== 0) return byTitle;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
