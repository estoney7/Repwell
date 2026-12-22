// Start and finish of a workout, set by hand (2.47): in history, and when finishing a
// workout that was left open.

import type { Workout } from './types';

const p = (n: number) => String(n).padStart(2, '0');

/** Local date and time as the iPhone date and time fields want them. */
export const dateField = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export const timeField = (iso: string) => {
  const d = new Date(iso);
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
};

const at = (date: string, time: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
};

/**
 * Start and finish from a date and two times. A finish earlier than the start is the next
 * day (training past midnight). No finish time means the length is not known: start and
 * finish are then the same moment.
 */
export function timesFrom(date: string, start: string, finish: string): { startedAt: string; endedAt: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}/.test(start)) return null;
  const from = at(date, start);
  if (Number.isNaN(from.getTime())) return null;
  let to = finish ? at(date, finish) : from;
  if (to < from) to = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1, to.getHours(), to.getMinutes());
  return { startedAt: from.toISOString(), endedAt: to.toISOString() };
}

/** Moves a workout to new times. Sets keep their place in it, so each tick time moves with the start. */
export function moveWorkout(w: Workout, startedAt: string, endedAt: string): Workout {
  const shift = new Date(startedAt).getTime() - new Date(w.startedAt).getTime();
  if (!shift) return { ...w, endedAt };
  return {
    ...w,
    startedAt,
    endedAt,
    entries: w.entries.map((e) => ({
      ...e,
      sets: e.sets.map((s) => (s.completedAt ? { ...s, completedAt: new Date(new Date(s.completedAt).getTime() + shift).toISOString() } : s))
    }))
  };
}

const MIN = 60_000;
/** From this long after the last ticked set, Finish offers to end the workout at that set. */
export const FORGOTTEN_MS = 45 * MIN;
/** From this long, the workout screen itself says the workout is still open. */
export const LEFT_OPEN_MS = 2 * 60 * MIN;

/** When the last set was ticked off, or null when none was. */
export function lastTickAt(w: Workout): string | null {
  let last: string | null = null;
  for (const e of w.entries) for (const s of e.sets) if (s.done && s.completedAt && (!last || s.completedAt > last)) last = s.completedAt;
  return last;
}

/** How long nothing has been ticked off, counted from the start when no set was. */
export const idleMs = (w: Workout, now = Date.now()): number => now - new Date(lastTickAt(w) ?? w.startedAt).getTime();
