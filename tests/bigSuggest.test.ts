import { describe, expect, it } from 'vitest';
import { fillAfterTick, followToday, repsFromTarget, suggestForSet } from '../src/lib/bigSuggest';
import type { LoggedSet, WorkoutEntry } from '../src/lib/types';

const set = (weightKg: number | null, reps: number | null, done = true, type: LoggedSet['type'] = 'normal'): LoggedSet => ({ id: Math.random().toString(), type, weightKg, reps, rpe: null, done, completedAt: null });
const entry = (sets: LoggedSet[], target?: string): WorkoutEntry => ({ id: 'e', exerciseId: 'x', sets, restSec: 90, supersetId: null, target } as WorkoutEntry);

describe('repsFromTarget', () => {
  it('reads a per set list', () => {
    const t = '6 sets: 12, 6, 1+, 1+, 6, 12. Rest 1-2 min';
    expect([0, 1, 2, 3, 4, 5].map((i) => repsFromTarget(t, i))).toEqual([12, 6, 1, 1, 6, 12]);
    expect(repsFromTarget(t, 9)).toBe(12);
  });
  it('reads fixed reps and the bottom of a range, not rest times', () => {
    expect(repsFromTarget('3 x 12, rest 1-2 min', 0)).toBe(12);
    expect(repsFromTarget('3 x 8-12, rest 1-2 min', 2)).toBe(8);
    expect(repsFromTarget('rest 2-5 min', 0)).toBeNull();
    expect(repsFromTarget(undefined, 0)).toBeNull();
  });
});

describe('suggestForSet', () => {
  it('takes the same set from last time', () => {
    const e = entry([set(null, null, false), set(null, null, false)]);
    expect(suggestForSet(e, 1, [set(60, 10), set(65, 8)])).toEqual({ weightKg: 65, reps: 8, from: 'last-time' });
    expect(suggestForSet(e, 1, [set(60, 10)])).toEqual({ weightKg: 60, reps: 10, from: 'last-time' });
  });
  it('falls back to the set just done today', () => {
    const e = entry([set(70, 6), set(null, null, false)]);
    expect(suggestForSet(e, 1, [])).toEqual({ weightKg: 70, reps: 6, from: 'earlier-set' });
  });
  it('falls back to reps from the target', () => {
    const e = entry([set(null, null, false), set(null, null, false)], '6 sets: 12, 6, 1+, 1+, 6, 12');
    expect(suggestForSet(e, 1, [])).toEqual({ weightKg: null, reps: 6, from: 'target' });
  });
  it('leaves sets with numbers alone', () => {
    const e = entry([set(50, null, false)]);
    expect(suggestForSet(e, 0, [set(60, 10)])).toBeNull();
  });
  it('puts what was done today before numbers borrowed from another day', () => {
    const e = entry([set(null, 10), set(null, null, false)]);
    expect(suggestForSet(e, 1, [set(45, 8), set(35, 8)], true)).toEqual({ weightKg: null, reps: 10, from: 'earlier-set' });
    expect(suggestForSet(entry([set(null, null, false)]), 0, [set(45, 8)], true)).toMatchObject({ weightKg: 45, reps: 8, from: 'last-time' });
    // A warm up done today is no guide for the first working set.
    expect(suggestForSet(entry([set(20, 10, true, 'warmup'), set(null, null, false)]), 1, [set(45, 8)], true)).toMatchObject({ weightKg: 45, from: 'last-time' });
  });
  it('ignores warm ups from last time for working sets', () => {
    const e = entry([set(null, null, false)]);
    expect(suggestForSet(e, 0, [set(20, 10, true, 'warmup'), set(80, 5)])).toEqual({ weightKg: 80, reps: 5, from: 'last-time' });
  });
});

describe('fillAfterTick', () => {
  const blank = () => set(null, null, false);
  it('fills the next set from the same set last time, not from the set just done', () => {
    const e = entry([set(75, 9), blank(), blank()]);
    const last = { entry: entry([set(70, 10), set(65, 8), set(60, 6)]) };
    expect(fillAfterTick(e, e.sets[0].id, last)).toEqual({ id: e.sets[1].id, weightKg: 65, reps: 8, carried: true });
  });
  it('leaves numbers already there alone', () => {
    const e = entry([set(75, 9), set(65, null, false)]);
    expect(fillAfterTick(e, e.sets[0].id, { entry: entry([set(70, 10), set(60, 8)]) })).toBeNull();
  });
  it('numbers typed today replace the ones borrowed from another day, not ones already changed', () => {
    const borrowed = () => ({ ...set(100, 5, false), carried: true });
    const e = entry([set(60, 12), borrowed(), set(55, 12, false), borrowed()]);
    followToday(e, e.sets[0].id);
    expect(e.sets.map((s) => [s.weightKg, s.reps])).toEqual([[60, 12], [60, 12], [55, 12], [60, 12]]);
    expect(e.sets[1].carried).toBe(true);
  });
  it('stays blank while history is being read', () => {
    const e = entry([set(50, 12), blank()]);
    expect(fillAfterTick(e, e.sets[0].id, undefined)).toBeNull();
  });
  it('copies the set just done only when there is no history', () => {
    const e = entry([set(50, 12), blank()]);
    expect(fillAfterTick(e, e.sets[0].id, null)).toEqual({ id: e.sets[1].id, weightKg: 50, reps: 12 });
  });
});
