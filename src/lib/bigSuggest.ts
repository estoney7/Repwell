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
 * A set that already has a weight or reps gets no suggestion.
 */
export function suggestForSet(entry: WorkoutEntry, setIndex: number, lastSets: LoggedSet[]): SetSuggestion | null {
  const set = entry.sets[setIndex];
  if (!set || set.done || set.weightKg != null || set.reps != null || set.sec != null) return null;
  const has = (s: LoggedSet | undefined) => !!s && (s.weightKg != null || s.reps != null || s.sec != null);
  // A timed exercise takes seconds, any other takes reps; the two are never mixed up.
  const amount = (s: LoggedSet) => (entry.timed ? { reps: null, ...(s.sec != null ? { sec: s.sec } : {}) } : { reps: s.reps });

  const lastSame = lastSets.filter((s) => s.done && s.type === set.type && has(s));
  const pos = entry.sets.slice(0, setIndex).filter((s) => s.type === set.type).length;
  const prev = lastSame[pos] ?? lastSame[lastSame.length - 1];
  if (prev) return { weightKg: prev.weightKg, ...amount(prev), from: 'last-time' };

  const earlier = entry.sets
    .slice(0, setIndex)
    .reverse()
    .filter((s) => s.done && has(s));
  const near = earlier.find((s) => s.type === set.type) ?? earlier[0];
  if (near) return { weightKg: near.weightKg, ...amount(near), from: 'earlier-set' };

  if (set.type === 'warmup') return null;
  if (entry.timed) {
    const sec = secFromTarget(entry.target);
    return sec != null ? { weightKg: null, reps: null, sec, from: 'target' } : null;
  }
  const workingIndex = entry.sets.slice(0, setIndex).filter((s) => s.type !== 'warmup').length;
  const reps = repsFromTarget(entry.target, workingIndex);
  return reps != null ? { weightKg: null, reps, from: 'target' } : null;
}
