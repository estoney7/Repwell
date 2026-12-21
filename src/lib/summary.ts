// Workout summary: how a finished workout compares with the last time the same
// template was done. Uses the same working set rule and volume as everywhere else.

import { isWorkingSet, workoutSetCount, workoutVolumeKg } from './calc';
import type { LoggedSet, Workout } from './types';

/** The previous finished workout of the same template, before this one started. */
export function previousSameTemplate(w: Workout, history: Workout[]): Workout | undefined {
  if (!w.templateId) return undefined;
  return history
    .filter((x) => x.id !== w.id && x.endedAt && x.templateId === w.templateId && x.startedAt < w.startedAt)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
}

/** Heaviest working set, more reps breaking a tie. */
export function bestSet(sets: LoggedSet[]): LoggedSet | undefined {
  return sets
    .filter(isWorkingSet)
    .sort((a, b) => (b.weightKg ?? 0) - (a.weightKg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
}

export type Trend = 'up' | 'same' | 'down' | 'new';

export interface ExerciseCompare {
  exerciseId: string;
  now: LoggedSet;
  before?: LoggedSet;
  trend: Trend;
}

/** Up when the best set is heavier, or the same weight for more reps. */
export function compareBest(now: LoggedSet, before?: LoggedSet): Trend {
  if (!before) return 'new';
  const dw = (now.weightKg ?? 0) - (before.weightKg ?? 0);
  if (Math.abs(dw) > 0.01) return dw > 0 ? 'up' : 'down';
  const dr = (now.reps ?? 0) - (before.reps ?? 0);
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
  for (const e of w.entries) {
    const now = bestSet(e.sets);
    if (!now) continue;
    const pe = prev?.entries.find((x) => x.exerciseId === e.exerciseId);
    const before = pe ? bestSet(pe.sets) : undefined;
    exercises.push({ exerciseId: e.exerciseId, now, before, trend: compareBest(now, before) });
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
export function compareWithLast(now: LoggedSet[], last: LoggedSet[]): { weightKg: number; reps: number } | null {
  const best = (sets: LoggedSet[]) =>
    sets
      .filter((s) => s.done && s.type !== 'warmup' && (s.reps ?? 0) > 0)
      .reduce<LoggedSet | null>((b, s) => (!b || (s.weightKg ?? 0) > (b.weightKg ?? 0) || ((s.weightKg ?? 0) === (b.weightKg ?? 0) && (s.reps ?? 0) > (b.reps ?? 0)) ? s : b), null);
  const a = best(now);
  const b = best(last);
  if (!a || !b) return null;
  return { weightKg: Math.round(((a.weightKg ?? 0) - (b.weightKg ?? 0)) * 1000) / 1000, reps: (a.reps ?? 0) - (b.reps ?? 0) };
}
