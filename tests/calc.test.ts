import { describe, expect, it } from 'vitest';
import { epley1RM, fromDisplay, platesPerSide, prsInWorkout, toDisplay, workoutVolumeKg } from '../src/lib/calc';
import type { LoggedSet, Workout } from '../src/lib/types';

const set = (id: string, weightKg: number, reps: number, extra: Partial<LoggedSet> = {}): LoggedSet => ({
  id, type: 'normal', weightKg, reps, rpe: null, done: true, completedAt: null, ...extra
});
const workout = (id: string, day: number, sets: LoggedSet[], exerciseId = 'lib:bench'): Workout => ({
  id, name: 'W', templateId: null, startedAt: `2026-01-${String(day).padStart(2, '0')}T10:00:00Z`, endedAt: `2026-01-${String(day).padStart(2, '0')}T11:00:00Z`,
  notes: '', updatedAt: '', entries: [{ id: id + 'e', exerciseId, restSec: 90, supersetId: null, notes: '', sets }]
});

describe('units', () => {
  it('round trips lb through kg storage', () => {
    for (const lb of [45, 135, 225, 227.5, 315, 2.5]) expect(toDisplay(fromDisplay(lb, 'lb'), 'lb')).toBe(lb);
  });
  it('keeps kg unchanged', () => expect(toDisplay(fromDisplay(102.5, 'kg'), 'kg')).toBe(102.5));
});

describe('Epley estimated 1RM', () => {
  it('returns the weight for a single', () => expect(epley1RM(100, 1)).toBe(100));
  it('matches weight x (1 + reps/30)', () => expect(epley1RM(100, 5)).toBeCloseTo(116.667, 2));
  it('handles missing values', () => {
    expect(epley1RM(null, 5)).toBeNull();
    expect(epley1RM(100, 0)).toBeNull();
  });
});

describe('PR detection', () => {
  const history = [workout('a', 1, [set('a1', 100, 5), set('a2', 100, 4)])];
  it('does not flag the first ever session', () => {
    expect(prsInWorkout(history[0], []).size).toBe(0);
  });
  it('flags weight, 1RM, volume and rep PRs against earlier workouts only', () => {
    const w = workout('b', 2, [set('b1', 105, 3), set('b2', 100, 6), set('b3', 90, 5)]);
    const prs = prsInWorkout(w, [...history, w]);
    expect(prs.get('b1')).toEqual(['weight']);
    expect(prs.get('b2')).toEqual(['1rm', 'volume', 'reps']);
    expect(prs.has('b3')).toBe(false);
  });
  it('ignores warmups and undone sets', () => {
    const w = workout('c', 3, [set('c1', 200, 5, { type: 'warmup' }), set('c2', 200, 5, { done: false })]);
    expect(prsInWorkout(w, [...history, w]).size).toBe(0);
  });
  it('counts a PR only once when beaten twice in the same workout', () => {
    const w = workout('d', 4, [set('d1', 110, 1), set('d2', 110, 1)]);
    const prs = prsInWorkout(w, [...history, w]);
    expect(prs.get('d1')).toContain('weight');
    expect(prs.get('d2') ?? []).not.toContain('weight');
  });
});

describe('volume and plates', () => {
  it('sums working sets only', () => {
    expect(workoutVolumeKg(workout('v', 1, [set('1', 100, 5), set('2', 50, 10, { type: 'warmup' })]))).toBe(500);
  });
  it('loads 225 lb as two 45s per side', () => expect(platesPerSide(225, 45, [45, 35, 25, 10, 5, 2.5]).plates).toEqual([45, 45]));
  it('reports a remainder that cannot be loaded', () => expect(platesPerSide(46, 45, [45, 2.5]).remainder).toBe(1));
});

import { muscleSets, weekStart } from '../src/lib/calc';
describe('muscle volume', () => {
  it('counts primary as 1 and secondary as 0.5 per working set', () => {
    const w = workout('m', 5, [set('1', 100, 5), set('2', 100, 5), set('3', 50, 10, { type: 'warmup' })]);
    const m = muscleSets([w], () => ({ primaryMuscles: ['chest'], secondaryMuscles: ['triceps', 'shoulders'] }), new Date('2026-01-01'), new Date('2026-02-01'));
    expect(Object.fromEntries(m)).toEqual({ chest: 2, triceps: 1, shoulders: 1 });
  });
  it('starts weeks on Monday', () => {
    expect(weekStart(new Date(2026, 11, 13)).getDay()).toBe(1); // Sunday 13 Dec 2026 -> Monday 7 Dec
    expect(weekStart(new Date(2026, 11, 13)).getDate()).toBe(7);
  });
});
