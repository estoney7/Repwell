// Training helpers added in v2.18: progression hints, warm up sets, comeback and deload.
// These only suggest numbers. They never change how records, 1RM or volume are worked out.

import type { LoggedSet, RepRangeValue } from './types';
import { localDay } from './body';

export type RepRange = RepRangeValue;

/**
 * Reads a rep range from a target such as "A1: 3 x 12-15" or "3 × 6-8, rest 2 min".
 * Only a range right after the "x" counts, so "rest 2-5 min" is never read as reps.
 * When there are several, the last one is used (warm up ranges come first). A range in
 * seconds ("2 x 30-60 s") is a time, not reps.
 */
export function parseRepRange(target: string | undefined | null): RepRange | null {
  if (!target) return null;
  // The last range wins, so "Warmup 3 x 8-12, then 3 x 1-6 working" reads the working sets.
  const all = [...target.matchAll(/[x×]\s*(\d{1,2})\s*[-–]\s*(\d{1,2})(?!\d|\s*(?:s|secs?|seconds)\b)/gi)];
  const m = all[all.length - 1];
  if (!m) return null;
  const low = Number(m[1]);
  const high = Number(m[2]);
  return high > low && low > 0 ? { low, high } : null;
}

/** The range in use for an exercise: one set by hand wins over one read from the target text. */
export function rangeFor(x: { repRange?: RepRange | null; target?: string; timed?: boolean }): RepRange | null {
  if (x.timed) return null;
  const r = x.repRange;
  if (r && r.high >= r.low && r.low > 0) return r;
  return parseRepRange(x.target);
}

/** Working sets: done sets that are not warm ups or drop sets. */
const working = (sets: LoggedSet[]) => sets.filter((s) => s.done && s.type !== 'warmup' && s.type !== 'drop');

/**
 * True once every working set planned for this exercise is ticked off at the same
 * weight with reps at or above the top of the range, so next time can go up.
 */
export function topOfRange(range: RepRange | null, sets: LoggedSet[]): boolean {
  if (!range) return false;
  const planned = sets.filter((s) => s.type !== 'warmup' && s.type !== 'drop');
  const work = working(sets);
  if (!work.length || work.length < planned.length) return false;
  if (work.some((s) => !s.weightKg || s.weightKg <= 0 || s.reps == null || s.reps < range.high)) return false;
  const top = Math.max(...work.map((s) => s.weightKg!));
  return !work.some((s) => Math.abs(s.weightKg! - top) > 0.01);
}

export interface ProgressionHint {
  fromKg: number;
  toKg: number;
  range: RepRange;
}

/**
 * Double progression: when every working set last time reached the top of the rep
 * range at the same weight, suggest one weight step more and reps back at the bottom.
 * Working sets here are done sets that are not warm ups or drop sets.
 */
export function progressionHint(target: string | RepRange | null | undefined, lastSets: LoggedSet[], stepKg: number): ProgressionHint | null {
  const range = typeof target === 'string' || target == null ? parseRepRange(target) : target;
  if (!range || stepKg <= 0) return null;
  const work = working(lastSets);
  if (!work.length) return null;
  if (work.some((s) => !s.weightKg || s.weightKg <= 0 || s.reps == null)) return null;
  const top = Math.max(...work.map((s) => s.weightKg!));
  // All working sets at the same weight (within rounding), each at or above the top of the range.
  if (work.some((s) => Math.abs(s.weightKg! - top) > 0.01)) return null;
  if (work.some((s) => s.reps! < range.high)) return null;
  return { fromKg: top, toKg: top + stepKg, range };
}

export interface WarmupSet {
  weight: number;
  reps: number;
}

/**
 * Warm up sets for a barbell lift, in the display unit: the empty bar for 10, then
 * about 40% x 5, 60% x 3 and 80% x 2 of the working weight. Each weight is rounded
 * down to what the bar and plates can actually make. A step less than 10% of the
 * working weight above the previous one is dropped.
 */
export function warmupPlan(work: number, bar: number, plates: number[]): WarmupSet[] {
  if (!(work > bar)) return [];
  const out: WarmupSet[] = [{ weight: bar, reps: 10 }];
  for (const [pct, reps] of [[0.4, 5], [0.6, 3], [0.8, 2]] as const) {
    const w = loadable(work * pct, bar, plates);
    // Skip a step that is barely heavier than the one before or reaches the working weight.
    if (w - out[out.length - 1].weight < work * 0.1 || w >= work) continue;
    out.push({ weight: w, reps });
  }
  return out;
}

/** Heaviest weight at or below target that the bar plus pairs of plates can make. */
export function loadable(target: number, bar: number, plates: number[]): number {
  if (target <= bar) return bar;
  let side = (target - bar) / 2;
  let total = bar;
  for (const p of [...plates].sort((a, b) => b - a)) {
    while (side >= p - 1e-9) {
      side -= p;
      total += 2 * p;
    }
  }
  return Math.round(total * 100) / 100;
}

/** Days since the last workout at or above which Repwell suggests easing back in. */
export const COMEBACK_DAYS = 10;
/** Share of last time's weight used when easing back in after a break, and in a deload. */
export const EASE_FACTOR = 0.9;

/** Whether a deload week is running: `until` is its last day, YYYY-MM-DD. */
export const deloadOn = (until: string | null | undefined, now = new Date()): boolean => !!until && localDay(now) <= until;

/** Reps offered in the rep range menus. */
export const REP_CHOICES = Array.from({ length: 30 }, (_, i) => i + 1);

/** Rounds a weight in kg down to the nearest step (also in kg). */
export function roundDownTo(kg: number, stepKg: number): number {
  if (stepKg <= 0) return kg;
  return Math.floor(kg / stepKg + 1e-9) * stepKg;
}

/**
 * Applies a comeback or deload to prefilled sets: carried weights are multiplied by
 * EASE_FACTOR and rounded down to the weight step. In a deload the last working set
 * of each exercise is also dropped when there are 3 or more, cutting volume about a third.
 */
export function easeSets(sets: LoggedSet[], stepKg: number, deload: boolean): LoggedSet[] {
  let out = sets.map((s) =>
    s.weightKg && s.weightKg > 0 && s.type !== 'warmup' ? { ...s, weightKg: roundDownTo(s.weightKg * EASE_FACTOR, stepKg) } : s
  );
  if (deload) {
    const working = out.filter((s) => s.type !== 'warmup');
    if (working.length >= 3) {
      const drop = working[working.length - 1];
      out = out.filter((s) => s !== drop);
    }
  }
  return out;
}
