// Workout summary: how a finished workout compares with the last time the same
// template was done. Uses the same working set rule and volume as everywhere else.

import { isTimedSet, isWorkingSet, workoutSetCount, workoutVolumeKg } from './calc';
import { setAmount } from './timed';
import type { LoggedSet, Workout } from './types';

/** The previous finished workout of the same template, before this one started. One done light on purpose (deload, after a break) is passed over if there is a full one. */
export function previousSameTemplate(w: Workout, history: Workout[]): Workout | undefined {
  if (!w.templateId) return undefined;
  const before = history
    .filter((x) => x.id !== w.id && x.endedAt && x.templateId === w.templateId && x.startedAt < w.startedAt)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return before.find((x) => !x.eased) ?? before[0];
}

/** Heaviest working set, more reps (or a longer time) breaking a tie. */
export function bestSet(sets: LoggedSet[]): LoggedSet | undefined {
  return sets
    .filter(isWorkingSet)
    .sort((a, b) => (b.weightKg ?? 0) - (a.weightKg ?? 0) || setAmount(b) - setAmount(a))[0];
}

export type Trend = 'up' | 'same' | 'down' | 'new';

export interface ExerciseCompare {
  /** The entry in the workout, since one exercise can appear more than once. */
  entryId: string;
  exerciseId: string;
  now: LoggedSet;
  before?: LoggedSet;
  trend: Trend;
}

/** Up when the best set is heavier, or the same weight for more reps or longer. */
export function compareBest(now: LoggedSet, before?: LoggedSet): Trend {
  if (!before) return 'new';
  const dw = (now.weightKg ?? 0) - (before.weightKg ?? 0);
  if (Math.abs(dw) > 0.01) return dw > 0 ? 'up' : 'down';
  const dr = setAmount(now) - setAmount(before);
  return dr > 0 ? 'up' : dr < 0 ? 'down' : 'same';
}

export interface WorkoutCompare {
  previous?: Workout;
  durationMs: number;
  prevDurationMs?: number;
  sets: number;
  prevSets?: number;
  volumeKg: number;
  prevVolumeKg?: number;
  exercises: ExerciseCompare[];
}

export function compareWorkout(w: Workout, history: Workout[], factor?: (exerciseId: string) => number): WorkoutCompare {
  const prev = previousSameTemplate(w, history);
  const dur = (x: Workout) => new Date(x.endedAt!).getTime() - new Date(x.startedAt).getTime();
  const exercises: ExerciseCompare[] = [];
  for (const [i, e] of w.entries.entries()) {
    const now = bestSet(e.sets);
    if (!now) continue;
    // An exercise done twice in a day is compared copy by copy: first with first, second with second.
    // Entries with only warm ups are left out of the count.
    const copy = w.entries.slice(0, i).filter((x) => x.exerciseId === e.exerciseId && bestSet(x.sets)).length;
    const same = prev?.entries.filter((x) => x.exerciseId === e.exerciseId && bestSet(x.sets)) ?? [];
    const pe = same[copy] ?? same[same.length - 1];
    const was = pe ? bestSet(pe.sets) : undefined;
    // Seconds are not compared with reps, if the exercise was switched since.
    const before = was && isTimedSet(was) === isTimedSet(now) ? was : undefined;
    exercises.push({ entryId: e.id, exerciseId: e.exerciseId, now, before, trend: compareBest(now, before) });
  }
  return {
    previous: prev,
    durationMs: dur(w),
    prevDurationMs: prev ? dur(prev) : undefined,
    sets: workoutSetCount(w),
    prevSets: prev ? workoutSetCount(prev) : undefined,
    volumeKg: workoutVolumeKg(w, factor),
    prevVolumeKg: prev ? workoutVolumeKg(prev, factor) : undefined,
    exercises
  };
}

/**
 * Best working set now against the best working set last time: the heaviest weight,
 * then the most reps at it. Warm ups are left out. Null until a set is ticked off here
 * and there is a last time to compare with.
 */
export function compareWithLast(now: LoggedSet[], last: LoggedSet[]): { weightKg: number; reps: number; timed?: true } | null {
  const a = bestSet(now);
  const b = bestSet(last);
  if (!a || !b || isTimedSet(a) !== isTimedSet(b)) return null;
  // For timed sets the second number is seconds.
  return { weightKg: Math.round(((a.weightKg ?? 0) - (b.weightKg ?? 0)) * 1000) / 1000, reps: setAmount(a) - setAmount(b), ...(isTimedSet(a) ? { timed: true as const } : {}) };
}
