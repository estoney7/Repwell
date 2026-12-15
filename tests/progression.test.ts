import { describe, expect, it } from 'vitest';
import { easeSets, loadable, parseRepRange, progressionHint, warmupPlan } from '../src/lib/progression';
import type { LoggedSet } from '../src/lib/types';
import { compareBest, compareWorkout } from '../src/lib/summary';

const set = (weightKg: number | null, reps: number | null, type: LoggedSet['type'] = 'normal', done = true): LoggedSet => ({ id: Math.random().toString(), type, weightKg, reps, rpe: null, done, completedAt: null });

describe('parseRepRange', () => {
  it('reads ranges after x', () => {
    expect(parseRepRange('A1: 3 × 12-15')).toEqual({ low: 12, high: 15 });
    expect(parseRepRange('3 x 6-8, rest 2-5 min')).toEqual({ low: 6, high: 8 });
    expect(parseRepRange('Warmup 3 x 8-12 (rest 1-2 min), then 3 x 1-6 working')).toEqual({ low: 1, high: 6 });
  });
  it('ignores rest ranges and fixed reps', () => {
    expect(parseRepRange('rest 2-5 min')).toBeNull();
    expect(parseRepRange('3 x 12 max')).toBeNull();
    expect(parseRepRange(undefined)).toBeNull();
  });
});

describe('progressionHint', () => {
  it('suggests a step up when every working set hit the top', () => {
    const h = progressionHint('3 x 12-15', [set(20, 10, 'warmup'), set(60, 15), set(60, 15), set(60, 16)], 2.5);
    expect(h).toEqual({ fromKg: 60, toKg: 62.5, range: { low: 12, high: 15 } });
  });
  it('does nothing when a set fell short or weights differ', () => {
    expect(progressionHint('3 x 12-15', [set(60, 15), set(60, 14)], 2.5)).toBeNull();
    expect(progressionHint('3 x 12-15', [set(60, 15), set(55, 15)], 2.5)).toBeNull();
    expect(progressionHint('3 x 12-15', [set(null, 15)], 2.5)).toBeNull();
    expect(progressionHint('3 x 12', [set(60, 15)], 2.5)).toBeNull();
  });
});

describe('warm ups', () => {
  const plates = [45, 35, 25, 10, 5, 2.5];
  it('rounds to loadable weights', () => {
    expect(loadable(90, 45, plates)).toBe(90);
    expect(loadable(88, 45, plates)).toBe(85);
    expect(loadable(40, 45, plates)).toBe(45);
  });
  it('builds a ramp for 225', () => {
    expect(warmupPlan(225, 45, plates)).toEqual([
      { weight: 45, reps: 10 },
      { weight: 90, reps: 5 },
      { weight: 135, reps: 3 },
      { weight: 180, reps: 2 }
    ]);
  });
  it('skips repeats for light lifts', () => {
    expect(warmupPlan(65, 45, plates).map((w) => w.weight)).toEqual([45]);
    expect(warmupPlan(45, 45, plates)).toEqual([]);
  });
});

describe('easeSets', () => {
  it('lowers weights 10% rounded down to the step', () => {
    const out = easeSets([set(100, 5, 'normal', false), set(20, 10, 'warmup', false)], 2.5, false);
    expect(out[0].weightKg).toBe(90);
    expect(out[1].weightKg).toBe(20);
  });
  it('drops one working set in a deload when there are 3 or more', () => {
    expect(easeSets([set(100, 5), set(100, 5), set(100, 5)], 2.5, true)).toHaveLength(2);
    expect(easeSets([set(100, 5), set(100, 5)], 2.5, true)).toHaveLength(2);
  });
});

describe('workout summary', () => {
  const wk = (id: string, day: number, sets: LoggedSet[]) => ({ id, name: 'A', templateId: 't1', startedAt: `2026-01-0${day}T10:00:00Z`, endedAt: `2026-01-0${day}T11:00:00Z`, notes: '', updatedAt: '', entries: [{ id: 'e', exerciseId: 'x', restSec: 0, supersetId: null, notes: '', sets }] });
  it('compares best sets with the last time the template was done', () => {
    const a = wk('a', 1, [set(100, 5), set(100, 5)]);
    const b = wk('b', 2, [set(100, 6), set(100, 5)]);
    const c = compareWorkout(b, [a, b]);
    expect(c.previous?.id).toBe('a');
    expect(c.exercises[0].trend).toBe('up');
    expect(c.prevSets).toBe(2);
  });
  it('rates heavier as up even with fewer reps', () => {
    expect(compareBest(set(105, 3), set(100, 5))).toBe('up');
    expect(compareBest(set(100, 5), set(100, 5))).toBe('same');
    expect(compareBest(set(100, 5))).toBe('new');
  });
});

describe('nextSetPosition', () => {
  it('goes down the list and alternates in a superset', async () => {
    const { nextSetPosition } = await import('../src/lib/workouts');
    const e = (id: string, ss: string | null, done: boolean[]) => ({ id, exerciseId: id, restSec: 0, supersetId: ss, notes: '', sets: done.map((d) => set(50, 5, 'normal', d)) });
    const w = { id: 'w', name: '', templateId: null, startedAt: '', endedAt: null, notes: '', updatedAt: '', entries: [e('a', null, [true, true]), e('b', 'g', [true, false]), e('c', 'g', [false, false])] };
    expect(nextSetPosition(w)).toEqual({ entryIndex: 2, setIndex: 0 });
    w.entries[2].sets[0].done = true;
    expect(nextSetPosition(w)).toEqual({ entryIndex: 1, setIndex: 1 });
    w.entries.forEach((x) => x.sets.forEach((s) => (s.done = true)));
    expect(nextSetPosition(w)).toBeNull();
  });
});

describe('RIR', () => {
  it('converts stored RPE to reps in reserve and back', async () => {
    const { rirFromRpe, rirLabel, rpeFromRir } = await import('../src/lib/calc');
    expect(rirFromRpe(8)).toBe(2);
    expect(rirLabel(8.5)).toBe('1.5');
    expect(rirLabel(6)).toBe('4+');
    expect(rirLabel(5)).toBe('4+');
    expect(rirLabel(null)).toBe('');
    expect(rpeFromRir(0)).toBe(10);
    expect(rpeFromRir(4)).toBe(6);
  });
});
