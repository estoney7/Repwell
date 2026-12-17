import { weekStart } from './calc';
import type { Workout } from './types';

const DAY = 86400000;
const WEEK = 7 * DAY;

/** Weeks in a row, ending this week or last, with at least one workout. */
export function weekStreak(workouts: Pick<Workout, 'startedAt'>[], now = new Date()): number {
  const weeks = new Set(workouts.map((w) => weekStart(new Date(w.startedAt)).getTime()));
  let wk = weekStart(now).getTime();
  if (!weeks.has(wk)) wk -= WEEK;
  let n = 0;
  while (weeks.has(wk)) {
    n++;
    wk = weekStart(new Date(wk - 3 * DAY)).getTime();
  }
  return n;
}

/** Flame size grows with the streak: 1 at one week, up to 1.6 at ten weeks or more. */
export const flameScale = (weeks: number) => Math.min(1.6, 1 + Math.max(0, weeks - 1) * 0.067);
