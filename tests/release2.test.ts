import { beforeEach, describe, expect, it } from 'vitest';
import lib from '../src/data/exercises.json';
import { db } from '../src/lib/db';
import { movesIn, suggestSubstitutes } from '../src/lib/substitutes';
import { progressionHint, rangeFor, topOfRange } from '../src/lib/progression';
import { finishWorkout, programRound, setTemplateRepRange, startWorkout, swapEntry } from '../src/lib/workouts';
import type { Exercise, LoggedSet, Template, Workout, WorkoutEntry } from '../src/lib/types';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

const all = (lib as Omit<Exercise, 'source'>[]).map((e) => ({ ...e, source: 'library' as const }));
const byId = new Map<string, Exercise>(all.map((e) => [e.id, e]));
const names = (id: string, opts = {}) => suggestSubstitutes(byId.get(id)!, all, byId, opts).map((s) => s.exercise.name);

describe('substitutions', () => {
  it('reads movements from names', () => {
    expect(movesIn('Barbell Bench Press - Medium Grip')).toContain('bench press');
    expect(movesIn('Leg Press')).toEqual(['leg press']);
  });
  it('suggests presses for a bench press and rows for a cable row', () => {
    const bench = names('lib:Barbell_Bench_Press_-_Medium_Grip').slice(0, 5);
    expect(bench).toContain('Dumbbell Bench Press');
    expect(bench.every((n) => /press/i.test(n))).toBe(true);
    const row = names('lib:Seated_Cable_Rows').slice(0, 5);
    expect(row.every((n) => /row/i.test(n))).toBe(true);
  });
  it('never suggests stretches or the exercise itself', () => {
    const list = suggestSubstitutes(byId.get('lib:Leg_Press')!, all, byId, { limit: 60 });
    expect(list.some((s) => s.exercise.category === 'stretching')).toBe(false);
    expect(list.some((s) => s.exercise.id === 'lib:Leg_Press')).toBe(false);
  });
  it('puts exercises done before first and keeps to the gym equipment', () => {
    const done = new Map([['lib:Hack_Squat', 6]]);
    expect(names('lib:Barbell_Squat', { doneCount: done })[0]).toBe('Hack Squat');
    const gym = suggestSubstitutes(byId.get('lib:Barbell_Squat')!, all, byId, { gymEquipment: ['dumbbell'] });
    expect(gym.length).toBeGreaterThan(0);
    expect(gym.every((s) => s.exercise.equipment === 'dumbbell')).toBe(true);
  });
});

const set = (kg: number | null, reps: number | null, done = true, type: LoggedSet['type'] = 'normal'): LoggedSet => ({ id: Math.random().toString(36), type, weightKg: kg, reps, rpe: null, done, completedAt: null });

describe('rep ranges', () => {
  it('prefers a range set by hand over the target text', () => {
    expect(rangeFor({ target: '3 x 6-8', repRange: { low: 8, high: 12 } })).toEqual({ low: 8, high: 12 });
    expect(rangeFor({ target: '3 x 6-8' })).toEqual({ low: 6, high: 8 });
    expect(rangeFor({ target: '3 x 12 max', repRange: null })).toBeNull();
    expect(progressionHint({ low: 8, high: 10 }, [set(50, 10), set(50, 10)], 2.5)?.toKg).toBe(52.5);
  });
  it('knows when every set today reached the top', () => {
    const r = { low: 6, high: 8 };
    expect(topOfRange(r, [set(20, 10, true, 'warmup'), set(60, 8), set(60, 9)])).toBe(true);
    expect(topOfRange(r, [set(60, 8), set(60, 7)])).toBe(false);
    expect(topOfRange(r, [set(60, 8), set(60, 8, false)])).toBe(false);
    expect(topOfRange(r, [set(60, 8), set(55, 8)])).toBe(false);
  });
  it('carries a template range into the workout and saves one back', async () => {
    const t: Template = { id: 't', name: 'Day 1', notes: '', createdAt: '', updatedAt: '', items: [{ id: 'i', exerciseId: 'lib:a', restSec: 60, supersetId: null, notes: '', repRange: { low: 6, high: 8 }, sets: [{ reps: null, weightKg: null, rpe: null, type: 'normal' }] }] };
    await db.templates.put(t);
    const w = await startWorkout(t);
    expect(w.entries[0].repRange).toEqual({ low: 6, high: 8 });
    await setTemplateRepRange('t', 'lib:a', 0, { low: 10, high: 12 });
    expect((await db.templates.get('t'))!.items[0].repRange).toEqual({ low: 10, high: 12 });
  });
});

describe('swap mid workout', () => {
  it('keeps ticked sets with the old exercise and moves the rest', async () => {
    const old: WorkoutEntry = { id: 'e', exerciseId: 'lib:a', restSec: 90, supersetId: null, notes: '', target: '3 x 6-8', sets: [set(60, 8), set(60, null, false), set(60, null, false)] };
    const out = await swapEntry(old, 'lib:b');
    expect(out).toHaveLength(2);
    expect(out[0].sets).toHaveLength(1);
    expect(out[1].exerciseId).toBe('lib:b');
    expect(out[1].sets).toHaveLength(2);
    expect(out[1].restSec).toBe(90);
    expect(out[1].target).toBe('3 x 6-8');
    expect(out[1].sets[0].weightKg).toBeNull();
  });
  it('fills in last time for the new exercise', async () => {
    const w: Workout = { id: 'w', name: 'x', templateId: null, startedAt: '2026-12-01T10:00:00Z', endedAt: null, notes: '', updatedAt: '', entries: [{ id: 'x', exerciseId: 'lib:b', restSec: 60, supersetId: null, notes: '', sets: [set(40, 10), set(40, 9)] }] };
    await db.workouts.put(w);
    await finishWorkout(w, true);
    const old: WorkoutEntry = { id: 'e', exerciseId: 'lib:a', restSec: 90, supersetId: null, notes: '', sets: [set(60, 8, false), set(60, 8, false)] };
    const out = await swapEntry(old, 'lib:b');
    expect(out).toHaveLength(1);
    expect(out[0].sets.map((s) => [s.weightKg, s.reps, s.carried])).toEqual([[40, 10, true], [40, 9, true]]);
  });
});

describe('program round', () => {
  const day = (n: number): Template => ({ id: `d${n}`, name: `Day ${n}`, notes: '', createdAt: '', updatedAt: '', program: 'P', programOrder: n, items: [] });
  const done = (id: string, date: string): Workout => ({ id: id + date, name: id, templateId: id, startedAt: date, endedAt: date, notes: '', updatedAt: '', entries: [] });
  it('counts rounds and marks the days done this round', () => {
    const days = [1, 2, 3].map(day);
    const hist = [done('d1', '2026-12-01'), done('d2', '2026-12-02'), done('d3', '2026-12-03'), done('d1', '2026-12-05'), done('d3', '2026-12-06')];
    const r = programRound(days, hist, 'P')!;
    expect(r.number).toBe(2);
    expect(r.days.map((d) => !!d.done)).toEqual([true, false, true]);
    expect(r.next.id).toBe('d2');
  });
  it('starts a new round when a day is repeated', () => {
    const r = programRound([1, 2, 3].map(day), [done('d1', '2026-12-01'), done('d1', '2026-12-02')], 'P')!;
    expect(r.number).toBe(2);
    expect(r.days.filter((d) => d.done)).toHaveLength(1);
  });
});

import { snapshotsToPrune } from '../src/lib/backup';
import { weekStreak } from '../src/lib/streak';
describe('restore point pruning', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const at = (daysAgo: number, id: number) => ({ id, createdAt: new Date(now.getTime() - daysAgo * 86400000).toISOString() });
  it('keeps the newest 10, one a week after that, and nothing past 4 months', () => {
    const list = Array.from({ length: 60 }, (_, i) => at(i * 3, i + 1)); // every 3 days for 180 days
    const drop = new Set(snapshotsToPrune(list, now));
    for (let i = 1; i <= 10; i++) expect(drop.has(i)).toBe(false);
    const kept = list.filter((s) => !drop.has(s.id));
    expect(kept.every((s) => now.getTime() - new Date(s.createdAt).getTime() <= 120 * 86400000)).toBe(true);
    expect(kept.length).toBeGreaterThan(14);
    expect(kept.length).toBeLessThan(30);
  });
  it('keeps old points when there are fewer than 10', () => {
    expect(snapshotsToPrune([at(200, 1), at(150, 2)], now)).toEqual([]);
  });
});
describe('week streak', () => {
  it('counts weeks in a row ending this week or last', () => {
    const now = new Date('2026-12-17T12:00:00');
    const d = (s: string) => ({ startedAt: new Date(s).toISOString() });
    expect(weekStreak([d('2026-12-15T10:00'), d('2026-12-08T10:00'), d('2026-12-01T10:00'), d('2026-11-17T10:00')], now)).toBe(3);
    expect(weekStreak([d('2026-12-08T10:00')], now)).toBe(1);
    expect(weekStreak([d('2026-11-24T10:00')], now)).toBe(0);
  });
});
