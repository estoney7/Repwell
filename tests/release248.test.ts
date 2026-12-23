import { describe, expect, it } from 'vitest';
import { muscleSets, plannedMuscles, prsForSet, recordsFor } from '../src/lib/calc';
import { directionOf, liftTrends } from '../src/lib/liftTrend';
import { noteWithoutSwaps, programSwapNames } from '../src/lib/movement';
import { recordHint } from '../src/lib/recordHint';
import { nextSetPosition } from '../src/lib/workouts';
import { MAPPED, shade } from '../src/ui/bodyMap';
import { MUSCLES } from '../src/ui/exercisePicker';
import library from '../src/data/exercises.json';
import type { LoggedSet, Workout, WorkoutEntry } from '../src/lib/types';

const DAY = 86_400_000;
const NOW = new Date('2026-12-23T12:00:00Z').getTime();
let n = 0;
const set = (kg: number | null, reps: number | null, x: Partial<LoggedSet> = {}): LoggedSet => ({ id: 's' + n++, type: 'normal', weightKg: kg, reps, rpe: null, done: true, completedAt: null, ...x });
const entry = (exerciseId: string, sets: LoggedSet[], x: Partial<WorkoutEntry> = {}): WorkoutEntry => ({ id: 'e' + n++, exerciseId, restSec: 60, supersetId: null, notes: '', sets, ...x });
const workout = (daysAgo: number, entries: WorkoutEntry[], x: Partial<Workout> = {}): Workout => {
  const at = new Date(NOW - daysAgo * DAY).toISOString();
  return { id: 'w' + n++, name: 'Day 1', templateId: 't1', startedAt: at, endedAt: at, notes: '', updatedAt: at, entries, ...x };
};

describe('next set', () => {
  const open = { done: false };
  const tick = (min: number) => ({ done: true, completedAt: new Date(NOW + min * 60_000).toISOString() });
  it('carries on from the exercise ticked last instead of going back to one skipped', () => {
    const w = workout(0, [entry('a', [set(50, 5, open)]), entry('b', [set(50, 5, tick(1)), set(50, 5, open)]), entry('c', [set(50, 5, open)])]);
    expect(nextSetPosition(w)).toEqual({ entryIndex: 1, setIndex: 1 });
    Object.assign(w.entries[1].sets[1], tick(2));
    expect(nextSetPosition(w)).toEqual({ entryIndex: 2, setIndex: 0 });
    Object.assign(w.entries[2].sets[0], tick(3));
    expect(nextSetPosition(w)).toEqual({ entryIndex: 0, setIndex: 0 });
  });
  it('goes round a superset, from the last exercise back to the first', () => {
    const ss = { supersetId: 'g' };
    const w = workout(0, [entry('a', [set(1, 1, tick(1)), set(1, 1, open)], ss), entry('b', [set(1, 1, tick(2)), set(1, 1, open)], ss), entry('c', [set(1, 1, open)])]);
    expect(nextSetPosition(w)).toEqual({ entryIndex: 0, setIndex: 1 });
    Object.assign(w.entries[0].sets[1], tick(3));
    expect(nextSetPosition(w)).toEqual({ entryIndex: 1, setIndex: 1 });
    Object.assign(w.entries[1].sets[1], tick(4));
    expect(nextSetPosition(w)).toEqual({ entryIndex: 2, setIndex: 0 });
  });
});

describe('record hint', () => {
  const before = [workout(7, [entry('x', [set(100, 8), set(100, 7)])])];
  it('names the fewest reps that beat a record, by the usual record rules', () => {
    const s = set(100, 8, { done: false });
    const e = entry('x', [s]);
    const h = recordHint(workout(0, [e]), e, s, before)!;
    expect(h.reps).toBe(9);
    const prior = recordsFor('x', before);
    expect(prsForSet({ ...s, done: true, reps: 9 }, prior)).toEqual(h.kinds);
    expect(prsForSet({ ...s, done: true, reps: 8 }, prior)).toEqual([]);
  });
  it('counts sets ticked earlier today', () => {
    const s = set(100, 8, { done: false });
    const e = entry('x', [set(100, 10), s]);
    expect(recordHint(workout(0, [e]), e, s, before)!.reps).toBe(11);
  });
  it('stays quiet when a record is far off, for warm ups and for a first time', () => {
    const light = set(40, 8, { done: false });
    const warm = set(100, 8, { done: false, type: 'warmup' });
    const e = entry('x', [light, warm]);
    expect(recordHint(workout(0, [e]), e, light, before)).toBeNull();
    expect(recordHint(workout(0, [e]), e, warm, before)).toBeNull();
    expect(recordHint(workout(0, [e]), e, light, [])).toBeNull();
  });
});

describe('lift trends', () => {
  const run = (kgs: number[], x: Partial<Workout>[] = []) => kgs.map((kg, i) => workout((kgs.length - i) * 4, [entry('x', [set(kg, 5)])], x[i]));
  it('compares the last 3 sessions with the 3 before', () => {
    expect(liftTrends(run([100, 100, 100, 100, 105, 110]), NOW)[0]).toMatchObject({ direction: 'up', sinceBest: 0 });
    expect(liftTrends(run([100, 100, 100, 100, 105, 110]), NOW)[0].pct).toBeCloseTo(10);
    expect(liftTrends(run([100, 100, 100, 100, 100, 100]), NOW)[0]).toMatchObject({ direction: 'steady', sinceBest: 5 });
    expect(liftTrends(run([100, 100, 110, 100, 100, 100]), NOW)[0]).toMatchObject({ direction: 'down', sinceBest: 3 });
  });
  it('leaves out light weeks, short histories and lifts not trained lately', () => {
    expect(liftTrends(run([100, 100, 100, 100, 90], [{}, {}, {}, {}, { eased: 'deload' }]), NOW)[0].values).toHaveLength(4);
    expect(liftTrends(run([100, 100, 100]), NOW)).toEqual([]);
    expect(liftTrends(run([100, 100, 100, 100]), NOW + 60 * DAY)).toEqual([]);
  });
  it('goes by reps for body weight lifts', () => {
    const ws = [8, 8, 8, 10].map((r, i) => workout(20 - i * 4, [entry('p', [set(null, r)])]));
    expect(liftTrends(ws, NOW)[0]).toMatchObject({ metric: 'reps', direction: 'up' });
  });
  it('has fixed limits', () => {
    expect([1, 0.9, -2.9, -3].map(directionOf)).toEqual(['up', 'steady', 'steady', 'down']);
  });
});

describe('body map', () => {
  it('can shade every muscle in the library and the custom exercise form', () => {
    const used = new Set((library as { primaryMuscles: string[]; secondaryMuscles: string[] }[]).flatMap((e) => [...e.primaryMuscles, ...e.secondaryMuscles]));
    expect([...new Set([...used, ...MUSCLES])].filter((m) => !MAPPED.has(m))).toEqual([]);
  });
  it('shades in four steps', () => {
    expect([0, 1, 4, 6, 8].map((v) => shade(v, 8))).toEqual([0, 1, 2, 3, 4]);
    expect(shade(0, 0)).toBe(0);
  });
  it('counts a plan the same way as the workout done from it', () => {
    const info = () => ({ primaryMuscles: ['chest'], secondaryMuscles: ['triceps'] });
    const sets = [set(20, 10, { type: 'warmup' }), set(60, 8), set(60, 8)];
    expect(plannedMuscles([{ exerciseId: 'x', sets }], info)).toEqual(muscleSets([workout(1, [entry('x', sets)])], info, new Date(0), new Date(NOW)));
  });
});

describe('program notes', () => {
  it('drops only the swap options, which show as a button', () => {
    const note = 'As written in the program: Curl\nSwap options: A, B or C. Keep elbows in.';
    expect(noteWithoutSwaps(note)).toBe('As written in the program: Curl\nKeep elbows in.');
    expect(programSwapNames(note)).toEqual(['A', 'B', 'C']);
    expect(noteWithoutSwaps('Swap options: A, B')).toBe('');
    expect(noteWithoutSwaps('Swap options: A, B\nSeat at 4')).toBe('Seat at 4');
    expect(noteWithoutSwaps('Seat at 4')).toBe('Seat at 4');
    expect(noteWithoutSwaps(undefined)).toBe('');
  });
});
