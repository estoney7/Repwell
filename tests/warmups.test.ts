import { describe, expect, it } from 'vitest';
import { findPastWarmups, roundToStep, scaleWarmups } from '../src/lib/warmups';
import { loadable } from '../src/lib/progression';
import type { LoggedSet, Workout } from '../src/lib/types';

const set = (weightKg: number | null, reps: number, type: LoggedSet['type'] = 'normal', done = true): LoggedSet => ({ id: Math.random().toString(), type, weightKg, reps, rpe: null, done, completedAt: null });
const wo = (date: string, exerciseId: string, sets: LoggedSet[]): Workout => ({
  id: date, name: 'Day 1', templateId: null, gymId: null, startedAt: date, endedAt: date, notes: '',
  entries: [{ id: date + 'e', exerciseId, restSec: 90, supersetId: null, notes: '', sets }]
} as unknown as Workout);

describe('findPastWarmups', () => {
  it('takes the newest session that had warm ups', () => {
    const h = [
      wo('2026-12-20', 'bench', [set(100, 5), set(100, 5)]),
      wo('2026-12-14', 'bench', [set(20, 10, 'warmup'), set(60, 5, 'warmup'), set(90, 5), set(85, 6)]),
      wo('2026-12-07', 'bench', [set(40, 5, 'warmup'), set(80, 5)])
    ];
    const p = findPastWarmups(h, 'bench')!;
    expect(p.date).toBe('2026-12-14');
    expect(p.workKg).toBe(90);
    expect(p.sets).toEqual([{ weightKg: 20, reps: 10 }, { weightKg: 60, reps: 5 }]);
  });
  it('ignores unticked warm ups and other exercises', () => {
    const h = [wo('2026-12-20', 'bench', [set(40, 5, 'warmup', false), set(80, 5)]), wo('2026-12-19', 'squat', [set(60, 5, 'warmup'), set(100, 5)])];
    expect(findPastWarmups(h, 'bench')).toBeNull();
  });
});

describe('scaleWarmups', () => {
  const plates = [45, 35, 25, 10, 5, 2.5];
  const bar = (w: number) => loadable(w, 45, plates);
  it('repeats last time exactly at the same working weight', () => {
    expect(scaleWarmups([{ weight: 45, reps: 10 }, { weight: 135, reps: 5 }], 225, 225, bar, 45)).toEqual([{ weight: 45, reps: 10 }, { weight: 135, reps: 5 }]);
  });
  it('scales to a heavier day, keeps the empty bar and rounds to plates', () => {
    // 135/225 = 60% of 245 = 147 -> 145; 185/225 of 245 = 201.4 -> 200
    expect(scaleWarmups([{ weight: 45, reps: 10 }, { weight: 135, reps: 5 }, { weight: 185, reps: 3 }], 225, 245, bar, 45)).toEqual([
      { weight: 45, reps: 10 }, { weight: 145, reps: 5 }, { weight: 200, reps: 3 }
    ]);
  });
  it('drops sets that reach the working weight or repeat', () => {
    expect(scaleWarmups([{ weight: 30, reps: 8 }, { weight: 35, reps: 5 }, { weight: 50, reps: 2 }], 50, 40, (w) => roundToStep(w, 5))).toEqual([
      { weight: 25, reps: 8 }, { weight: 30, reps: 5 }
    ]);
    expect(scaleWarmups([{ weight: 20, reps: 8 }, { weight: 22, reps: 5 }], 60, 30, (w) => roundToStep(w, 5))).toEqual([{ weight: 10, reps: 8 }]);
  });
  it('keeps body weight warm ups as they are', () => {
    expect(scaleWarmups([{ weight: null, reps: 10 }], 50, 60, (w) => w)).toEqual([{ weight: null, reps: 10 }]);
  });
});
