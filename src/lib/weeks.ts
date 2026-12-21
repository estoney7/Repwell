import { weekStart } from './calc';

/** Monday of the week `offset` weeks from the one holding `now` (0 = this week, -1 = last week). */
export function weekFrom(offset: number, now = new Date()): Date {
  const m = weekStart(now);
  return new Date(m.getFullYear(), m.getMonth(), m.getDate() + offset * 7);
}

/** How far back the week strip can go: the week of the oldest workout, or this week when there is none. */
export function oldestWeekOffset(workouts: { startedAt: number | string }[], now = new Date()): number {
  if (!workouts.length) return 0;
  const oldest = Math.min(...workouts.map((w) => new Date(w.startedAt).getTime()));
  const a = weekStart(new Date(oldest));
  const b = weekStart(now);
  // Round, since a week across a clock change is not exactly 7 x 24 h.
  return Math.min(0, Math.round((a.getTime() - b.getTime()) / (7 * 86400000)));
}

/** "This week", "Last week", "Next week", or the dates, such as "Nov 30 to Dec 6" (with the year when it is not this year). */
export function weekLabel(offset: number, now = new Date()): string {
  if (offset === 0) return 'This week';
  if (offset === -1) return 'Last week';
  if (offset === 1) return 'Next week';
  const from = weekFrom(offset, now);
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6);
  const md = (d: Date) => d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
  const sameMonth = from.getMonth() === to.getMonth();
  const year = to.getFullYear() !== now.getFullYear() ? `, ${to.getFullYear()}` : '';
  return `${md(from)} to ${sameMonth ? to.getDate() : md(to)}${year}`;
}
