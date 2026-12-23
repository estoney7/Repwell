// Timed sets (2.47): planks, holds, carries and cardio are counted in seconds instead of
// reps. An exercise in a workout is timed or not as a whole (WorkoutEntry.timed); each set
// then stores `sec` and leaves reps empty.

import type { Exercise, LoggedSet, Unit, WorkoutEntry } from './types';
import { formatWeight, isTimedSet } from './calc';

export { isTimedSet };

type Named = Pick<Exercise, 'name' | 'category'>;

const HOLD = /\b(planks?|side bridge|wall sits?|l ?sits?|dead ?hangs?|(one|two) (handed|arm) hang|hollow (body )?hold|isometric|static|holds?|carry|carries|(farmers?|suitcase|yoke|waiters?) (walk|carry))\b/;
/** Words that make a plank or hang a counted movement after all. */
const COUNTED = /\b(clean|snatch|press|row|raises?|curls?|taps?|jacks?|to (side )?plank|alternat\w+|wipers|squeezes|up downs?|push ups?|pull ups?|rolls?|reach\w*|circles?|kicks?)\b/;
const COUNTED_CARDIO = /burpee|jumping jack/i;

/** Whether an exercise is normally counted in seconds, from its name and category. */
export function guessTimed(ex: Named | undefined | null): boolean {
  if (!ex) return false;
  const n = ex.name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  if (ex.category === 'cardio') return !COUNTED_CARDIO.test(ex.name);
  return HOLD.test(n) && !COUNTED.test(n);
}

/** Seconds asked for in a target such as "3 x 45 s" or "2 x 30-60 sec" (the lower number), or null. */
export function secFromTarget(target: string | undefined | null): number | null {
  const m = target?.match(/[x×]\s*(\d{1,3})(?:\s*[-–]\s*\d{1,3})?\s*(?:s|secs?|seconds)\b/i);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** How an exercise was counted in a past workout: by its own flag, else by what was logged. */
export function loggedAsTimed(e: Pick<WorkoutEntry, 'timed' | 'sets'> | undefined | null): boolean | undefined {
  if (!e) return undefined;
  if (e.timed != null) return e.timed;
  const done = e.sets.filter((s) => s.done);
  if (done.some(isTimedSet)) return true;
  return done.some((s) => s.reps != null) ? false : undefined;
}

/** "45 s", or "1:30" from a minute up. */
export function fmtSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Reps, or seconds for a timed set: the number that says how much was done at that weight. */
export const setAmount = (s: Pick<LoggedSet, 'reps' | 'sec'>): number => (isTimedSet(s) ? s.sec! : s.reps ?? 0);

/** One set in words: "185 lb × 5", "BW × 12", "45 s", "50 lb × 45 s". */
export function setText(s: Pick<LoggedSet, 'weightKg' | 'reps' | 'sec'>, unit: Unit, opts: { bw?: string; noUnit?: boolean } = {}): string {
  const timed = isTimedSet(s);
  const amount = timed ? fmtSec(s.sec!) : String(s.reps ?? 0);
  if (!s.weightKg) return timed ? amount : `${opts.bw ?? 'BW'} × ${amount}`;
  return `${formatWeight(s.weightKg, unit)}${opts.noUnit ? '' : ` ${unit}`} × ${amount}`;
}

/** Switches an exercise between reps and time. Sets already ticked off keep what was logged. */
export function setTimed(e: Pick<WorkoutEntry, 'timed' | 'sets'>, timed: boolean): void {
  e.timed = timed;
  for (const s of e.sets) {
    if (s.done) continue;
    if (timed) s.reps = null;
    else delete s.sec;
  }
}
