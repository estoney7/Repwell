// Easing back in after a break (2.47): every program day starts lighter the first time it is
// done after time off, not only the very first workout back.

import type { Template, Workout } from './types';
import { COMEBACK_DAYS } from './progression';
import { daysBetween } from './weeks';

/** How long after the first workout back a day still counts as "first time since the break". */
export const COMEBACK_WINDOW_DAYS = 28;

export interface Comeback {
  daysOff: number;
  /** True for the first workout after the break, false for a day whose turn comes later. */
  first: boolean;
}

const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');

/** Whether a workout is this program day: started from its template, or imported under the same name. */
export const isDayOf = (w: Workout, t: Pick<Template, 'id' | 'name'>): boolean =>
  w.templateId === t.id || (w.templateId == null && norm(w.name) === norm(t.name));

/**
 * Whether starting this day now should ease back in, and after how long a break. Null when
 * there was no break of 10 days or more, the day has been done since, it was never done
 * before the break, or the first workout back was started at full weights on purpose.
 * `finished` is newest first, as finishedWorkouts() gives it.
 */
export function comebackFor(t: Pick<Template, 'id' | 'name'> | undefined, finished: Workout[], now = new Date()): Comeback | null {
  if (!t || !finished.length) return null;
  const at = (i: number) => new Date(finished[i].startedAt);
  const off = daysBetween(at(0), now);
  if (off >= COMEBACK_DAYS) return { daysOff: off, first: true };
  for (let i = 0; i < finished.length - 1; i++) {
    if (daysBetween(at(i), now) > COMEBACK_WINDOW_DAYS || isDayOf(finished[i], t)) return null;
    const gap = daysBetween(at(i + 1), at(i));
    if (gap < COMEBACK_DAYS) continue;
    const firstBack = finished.slice(0, i + 1).reverse().find((w) => w.templateId);
    if (firstBack && !firstBack.eased) return null;
    return finished.slice(i + 1).some((w) => isDayOf(w, t)) ? { daysOff: gap, first: false } : null;
  }
  return null;
}
