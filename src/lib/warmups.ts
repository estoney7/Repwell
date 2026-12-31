// Warm up suggestions from your own history (v2.38). The last time warm ups were logged
// for an exercise, each one is taken as a share of that day's top working weight and
// scaled to today's working weight. Reps stay as they were. Without any logged warm ups,
// barbell lifts fall back to the standard ramp in progression.ts.
import type { LoggedSet, Workout } from './types';

/** How many past sessions of an exercise are searched for logged warm ups. */
export const WARMUP_LOOKBACK = 8;

export interface PastWarmups {
  /** Done warm up sets of that session, in order, in kg. */
  sets: { weightKg: number | null; reps: number }[];
  /** Heaviest working set that day, in kg. */
  workKg: number;
  date: string;
  name: string;
}

const isWork = (s: LoggedSet) => s.done && s.type !== 'warmup' && s.type !== 'drop' && (s.weightKg ?? 0) > 0;

/**
 * The most recent session (newest first list, within WARMUP_LOOKBACK sessions of this
 * exercise) that had warm ups ticked off before a weighted working set.
 */
export function findPastWarmups(history: Workout[], exerciseId: string): PastWarmups | null {
  let seen = 0;
  for (const w of history) {
    if (w.endedAt == null) continue;
    const entries = w.entries.filter((e) => e.exerciseId === exerciseId && e.sets.some((s) => s.done));
    if (!entries.length) continue;
    // Warm ups may be logged as an exercise of their own ahead of the working sets (3.3.2).
    const sets = entries.flatMap((e) => e.sets);
    const warm = sets.filter((s) => s.done && s.type === 'warmup' && (s.reps ?? 0) > 0);
    const work = sets.filter(isWork);
    if (warm.length && work.length)
      return {
        sets: warm.map((s) => ({ weightKg: s.weightKg, reps: s.reps! })),
        workKg: Math.max(...work.map((s) => s.weightKg!)),
        date: w.startedAt,
        name: w.name
      };
    if (++seen >= WARMUP_LOOKBACK) break;
  }
  return null;
}

export interface ScaledWarmup {
  /** Display unit; null for a set done with no added weight. */
  weight: number | null;
  reps: number;
}

/**
 * Scales past warm ups to today's working weight. All weights are in the display unit.
 * `round` turns a raw weight into one that can be loaded (plates for a barbell, the
 * weight step otherwise). The empty bar stays the empty bar. A warm up that would reach
 * today's working weight is dropped, and so is one that repeats the weight before it.
 */
export function scaleWarmups(
  past: { weight: number | null; reps: number }[],
  pastWork: number,
  todayWork: number,
  round: (w: number) => number,
  bar?: number
): ScaledWarmup[] {
  if (!(pastWork > 0) || !(todayWork > 0)) return [];
  const same = Math.abs(pastWork - todayWork) < 0.01;
  const out: ScaledWarmup[] = [];
  for (const s of past) {
    let w: number | null;
    if (s.weight == null || s.weight <= 0) w = null;
    else if (same) w = s.weight;
    else if (bar != null && Math.abs(s.weight - bar) < 0.01) w = bar;
    else w = round((s.weight / pastWork) * todayWork);
    if (w != null && w >= todayWork - 0.01) continue;
    const prev = out[out.length - 1];
    if (prev && w != null && prev.weight != null && Math.abs(prev.weight - w) < 0.01) continue;
    out.push({ weight: w, reps: s.reps });
  }
  return out;
}

/** Rounds to the nearest weight step, never below one step. */
export function roundToStep(w: number, step: number): number {
  if (!(step > 0)) return Math.round(w * 100) / 100;
  return Math.max(step, Math.round(Math.round(w / step) * step * 100) / 100);
}
