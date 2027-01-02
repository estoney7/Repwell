// Numbers offered in the large text view when the next set is still blank, so a set
// can be logged with one tap on Done. These are suggestions only: nothing is saved
// until Done is tapped, and records, 1RM and volume are worked out as before.

import type { LoggedSet, WorkoutEntry } from './types';
import { secFromTarget } from './timed';

export interface SetSuggestion {
  weightKg: number | null;
  reps: number | null;
  /** Set instead of reps for a timed exercise. */
  sec?: number;
  /** Where the numbers came from, for the small line under them. */
  from: 'earlier-set' | 'last-time' | 'target';
}

/**
 * Reps for one working set read from the target text.
 * "6 sets: 12, 6, 1+, 1+, 6, 12" gives the number at that position (1+ reads as 1).
 * "3 x 12" gives 12 for every set. "3 x 8-12" gives the bottom of the range.
 */
export function repsFromTarget(target: string | undefined | null, workingIndex: number): number | null {
  if (!target) return null;
  const list = target.match(/sets?\s*(?:of)?\s*:\s*((?:\d{1,2}\+?\s*,\s*)+\d{1,2}\+?)/i);
  if (list) {
    const nums = list[1].split(',').map((x) => parseInt(x, 10));
    const n = nums[Math.min(workingIndex, nums.length - 1)];
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  const all = [...target.matchAll(/[x×]\s*(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?/gi)];
  const m = all[all.length - 1];
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 ? n : null;
}

/**
 * Suggest weight and reps for a blank set. In order:
 * 1. the same set last time (same position among sets of its type),
 * 2. the nearest set already done in this workout for this exercise,
 * 3. reps from the target text (weight left empty).
 * With `borrowed` (last time was another day), what was done today goes first (3.6.1): dips
 * done at bodyweight today do not get the weight of the strength day.
 * A set that already has a weight or reps gets no suggestion.
 */
export function suggestForSet(entry: WorkoutEntry, setIndex: number, lastSets: LoggedSet[], borrowed = false): SetSuggestion | null {
  const set = entry.sets[setIndex];
  if (!set || set.done || set.weightKg != null || set.reps != null || set.sec != null) return null;
  const has = (s: LoggedSet | undefined) => !!s && (s.weightKg != null || s.reps != null || s.sec != null);
  // A timed exercise takes seconds, any other takes reps; the two are never mixed up.
  const amount = (s: LoggedSet) => (entry.timed ? { reps: null, ...(s.sec != null ? { sec: s.sec } : {}) } : { reps: s.reps });

  const lastSame = lastSets.filter((s) => s.done && s.type === set.type && has(s));
  const pos = entry.sets.slice(0, setIndex).filter((s) => s.type === set.type).length;
  const prev = lastSame[pos] ?? lastSame[lastSame.length - 1];
  const lastTime: SetSuggestion | null = prev ? { weightKg: prev.weightKg, ...amount(prev), from: 'last-time' } : null;
  if (lastTime && !borrowed) return lastTime;

  const earlier = entry.sets
    .slice(0, setIndex)
    .reverse()
    .filter((s) => s.done && has(s));
  const near = earlier.find((s) => s.type === set.type) ?? (lastTime ? undefined : earlier[0]);
  if (near) return { weightKg: near.weightKg, ...amount(near), from: 'earlier-set' };
  if (lastTime) return lastTime;

  if (set.type === 'warmup') return null;
  if (entry.timed) {
    const sec = secFromTarget(entry.target);
    return sec != null ? { weightKg: null, reps: null, sec, from: 'target' } : null;
  }
  const workingIndex = entry.sets.slice(0, setIndex).filter((s) => s.type !== 'warmup').length;
  const reps = repsFromTarget(entry.target, workingIndex);
  return reps != null ? { weightKg: null, reps, from: 'target' } : null;
}

/**
 * Numbers for the next set after `setId` is ticked off, when that next set is still blank.
 * They come from the same set last time, not from the set just done (3.0.1), also when that
 * was on another day (3.6). The set just done is copied only when the exercise has no history.
 * `last` is undefined while history is still being read.
 */
export function fillAfterTick(
  entry: WorkoutEntry,
  setId: string,
  last: { entry: WorkoutEntry; other?: boolean } | null | undefined
): { id: string; weightKg: number | null; reps: number | null; sec?: number; carried?: boolean } | null {
  const i = entry.sets.findIndex((s) => s.id === setId);
  const set = entry.sets[i];
  const next = entry.sets[i + 1];
  if (!set || !next || next.done || next.weightKg != null || next.reps != null || next.sec != null) return null;
  if (last === undefined) return null;
  const sug = suggestForSet(entry, i + 1, last?.entry.sets ?? [], last?.other);
  if (sug?.from === 'last-time') {
    const { from: _, ...nums } = sug;
    if (nums.weightKg != null || nums.reps != null || nums.sec != null) return { id: next.id, ...nums, carried: true };
  }
  if (next.type !== set.type) return null;
  return { id: next.id, weightKg: set.weightKg, reps: set.reps, ...(set.sec != null ? { sec: set.sec } : {}) };
}

/**
 * Numbers borrowed from another day give way to today's (3.6): once a set is ticked with
 * numbers that were changed, the sets after it that still hold borrowed ones take them too.
 */
export function followToday(entry: WorkoutEntry, setId: string): void {
  const i = entry.sets.findIndex((s) => s.id === setId);
  const set = entry.sets[i];
  if (!set) return;
  for (const s of entry.sets.slice(i + 1)) {
    if (s.done || !s.carried || s.type !== set.type) continue;
    s.weightKg = set.weightKg;
    s.reps = set.reps;
    if (set.sec != null) s.sec = set.sec;
  }
}
