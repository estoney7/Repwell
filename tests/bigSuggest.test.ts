import { describe, expect, it } from 'vitest';
import { repsFromTarget, suggestForSet } from '../src/lib/bigSuggest';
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
  it('ignores warm ups from last time for working sets', () => {
    const e = entry([set(null, null, false)]);
    expect(suggestForSet(e, 0, [set(20, 10, true, 'warmup'), set(80, 5)])).toEqual({ weightKg: 80, reps: 5, from: 'last-time' });
  });
});
