// What a lift can be charted by (2.47). Lifts done with body weight only have no weight to
// chart, so they go by reps; timed exercises go by seconds.

import { epley1RM, isTimedSet, isWorkingSet } from './calc';
import type { LoggedSet, Workout } from './types';

export type Metric = '1rm' | 'heaviest' | 'volume' | 'reps' | 'time';
export const METRICS: Metric[] = ['1rm', 'heaviest', 'volume', 'reps', 'time'];
export const METRIC_LABEL: Record<Metric, string> = {
  '1rm': 'Best estimated 1RM per session',
  heaviest: 'Heaviest set per session',
  volume: 'Total volume per session',
  reps: 'Most reps in a set per session',
  time: 'Longest set per session',
};
export const METRIC_SHORT: Record<Metric, string> = { '1rm': 'Est. 1RM', heaviest: 'Heaviest', volume: 'Volume', reps: 'Reps', time: 'Time' };

export const workingSetsOf = (w: Workout, exerciseId: string): LoggedSet[] =>
  w.entries.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets.filter(isWorkingSet));

/** The charts that have something to show for these sets, and the one that fits most of them. */
export function metricsFor(sets: LoggedSet[]): { can: Metric[]; best: Metric } {
  const timed = sets.filter(isTimedSet).length;
  const loaded = sets.filter((s) => !isTimedSet(s) && s.weightKg).length;
  const bare = sets.length - timed - loaded;
  const can = METRICS.filter((m) => {
    if (m === 'time') return timed > 0;
    if (m === 'reps') return loaded + bare > 0;
    if (m === 'heaviest') return sets.some((s) => s.weightKg);
    return loaded > 0;
  });
  const best: Metric = timed > loaded + bare ? 'time' : loaded >= bare && loaded > 0 ? '1rm' : 'reps';
  return { can, best };
}

/** One session's value for a chart: kg for weights, a count for reps, seconds for time. 0 = nothing to show. */
export function sessionValue(sets: LoggedSet[], metric: Metric, factor = 1): number {
  let v = 0;
  for (const s of sets) {
    const kg = s.weightKg ?? 0;
    if (metric === 'time') v = Math.max(v, isTimedSet(s) ? s.sec! : 0);
    else if (metric === 'heaviest') v = Math.max(v, kg);
    else if (isTimedSet(s)) continue;
    else if (metric === '1rm') v = Math.max(v, epley1RM(kg, s.reps) ?? 0);
    else if (metric === 'volume') v += kg * (s.reps ?? 0) * factor;
    else v = Math.max(v, s.reps ?? 0);
  }
  return v;
}

export const isWeightMetric = (m: Metric) => m !== 'reps' && m !== 'time';
