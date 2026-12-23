/* eslint-disable */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/lib/db';
import { buildBackup, parseBackup, restoreBackup, workoutsToCsv } from '../src/lib/backup';
import { prsInWorkout, recordsFor } from '../src/lib/calc';
import { comebackFor } from '../src/lib/comeback';
import { buildWorkouts, fillTimes, guessMapping, parseDelimited } from '../src/lib/importer';
import { IMAGE_BASE } from '../src/lib/library';
import { photoUrls } from '../src/lib/photos';
import { rangeFor } from '../src/lib/progression';
import { spreadOffer } from '../src/lib/spread';
import { bestSet, compareWorkout } from '../src/lib/summary';
import { fmtSec, guessTimed, loggedAsTimed, secFromTarget, setText, setTimed } from '../src/lib/timed';
import { dateField, idleMs, lastTickAt, moveWorkout, timeField, timesFrom } from '../src/lib/times';
import { metricsFor, sessionValue } from '../src/lib/trend';
import { finishWorkout, startWorkout, withFullWeights } from '../src/lib/workouts';
import { canHandOver, healthText, shortcutUrl } from '../src/ui/health';
import { finishEdit } from '../src/ui/history';
import library from '../src/data/exercises.json';
import type { LoggedSet, Template, Workout, WorkoutEntry } from '../src/lib/types';

// The 8 improvements of 2.47.

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal('dispatchEvent', () => true);

let n = 0;
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const set = (kg: number | null, reps: number | null, x: Partial<LoggedSet> = {}): LoggedSet => ({ id: 's' + n++, type: 'normal', weightKg: kg, reps, rpe: null, done: true, completedAt: null, ...x });
const hold = (sec: number, kg: number | null = null, x: Partial<LoggedSet> = {}) => set(kg, null, { sec, ...x });
const entry = (exerciseId: string, sets: LoggedSet[], x: Partial<WorkoutEntry> = {}): WorkoutEntry => ({ id: 'e' + n++, exerciseId, restSec: 60, supersetId: null, notes: '', sets, ...x });
const workout = (id: string, startedAt: string, entries: WorkoutEntry[], x: Partial<Workout> = {}): Workout => ({
  id, name: 'Day 1', templateId: 't1', gymId: null, startedAt, endedAt: new Date(new Date(startedAt).getTime() + 50 * 60000).toISOString(), notes: '', entries, updatedAt: startedAt, ...x
});
const tset = (reps: number | null, x = {}) => ({ reps, weightKg: null, rpe: null, type: 'normal' as const, ...x });
const template = (id: string, exerciseId: string, x: Partial<Template> = {}): Template => ({
  id, name: id === 't1' ? 'Day 1' : 'Day 2', notes: '', createdAt: '2026-01-01', updatedAt: '2026-01-01',
  items: [{ id: 'i' + id, exerciseId, restSec: 60, supersetId: null, notes: '', sets: [tset(10), tset(10), tset(10)] }], ...x
});

beforeEach(async () => {
  store.clear();
  await Promise.all([db.workouts.clear(), db.templates.clear(), db.settings.clear(), db.snapshots.clear(), db.gyms.clear(), db.customExercises.clear(), db.body.clear()]);
});

describe('1: a weight change on the sets left', () => {
  it('gives the sets left the same weight, leaving ticked sets, warm ups and drop sets alone', () => {
    const s = [set(20, 10, { type: 'warmup', done: false }), set(100, 8), set(90, 8, { done: false }), set(100, 8, { done: false }), set(100, 8, { done: false }), set(60, 12, { type: 'drop', done: false })];
    const o = spreadOffer(s, s[2].id, 100)!;
    expect(o).toMatchObject({ mode: 'same', kg: 90 });
    expect([...o.to.keys()]).toEqual([s[3].id, s[4].id]);
  });
  it('moves a pyramid by the same amount and never below zero', () => {
    const s = [set(65, 8, { done: false }), set(70, 6, { done: false }), set(4, 5, { done: false })];
    const o = spreadOffer(s, s[0].id, 60)!;
    expect(o.mode).toBe('shift');
    expect([...o.to.values()]).toEqual([75, 9]);
    const down = spreadOffer([{ ...s[0], weightKg: 50 }, s[1], s[2]], s[0].id, 60)!;
    expect([...down.to.values()]).toEqual([60, 0]);
  });
  it('offers nothing without a change, a weight or sets left', () => {
    const s = [set(100, 8, { done: false }), set(100, 8, { done: false })];
    expect(spreadOffer(s, s[0].id, 100)).toBeNull();
    expect(spreadOffer(s, s[1].id, 90)).toBeNull();
    expect(spreadOffer([{ ...s[0], weightKg: null }, s[1]], s[0].id, 100)).toBeNull();
  });
  it('fills blank sets when a weight is typed for the first time', () => {
    const s = [set(50, null, { done: false }), set(null, null, { done: false })];
    expect(spreadOffer(s, s[0].id, null)).toMatchObject({ mode: 'same', kg: 50 });
  });
});

describe('2: a forgotten Finish and editable times', () => {
  const w = workout('w', '2026-12-01T18:00:00.000Z', [entry('lib:A', [set(100, 5, { completedAt: '2026-12-01T18:10:00.000Z' }), set(100, 5, { completedAt: '2026-12-01T18:40:00.000Z' }), set(100, 5, { done: false, completedAt: null })])], { endedAt: null });
  it('knows the last ticked set and how long nothing happened', () => {
    expect(lastTickAt(w)).toBe('2026-12-01T18:40:00.000Z');
    expect(idleMs(w, new Date('2026-12-01T20:40:00.000Z').getTime())).toBe(2 * 3600_000);
    expect(lastTickAt({ ...w, entries: [] })).toBeNull();
  });
  it('ends the workout at the time asked for, never before it started', async () => {
    const a = await finishWorkout(w, true, lastTickAt(w)!);
    expect(a.endedAt).toBe('2026-12-01T18:40:00.000Z');
    expect(a.entries[0].sets).toHaveLength(2);
    expect((await finishWorkout(w, true, '2026-12-01T10:00:00.000Z')).endedAt).toBe(w.startedAt);
  });
  it('reads date and times, past midnight and with an unknown length', () => {
    const t = timesFrom('2026-12-01', '23:30', '00:20')!;
    expect(new Date(t.endedAt).getTime() - new Date(t.startedAt).getTime()).toBe(50 * 60000);
    expect([dateField(t.startedAt), timeField(t.startedAt)]).toEqual(['2026-12-01', '23:30']);
    const u = timesFrom('2026-12-01', '18:00', '')!;
    expect(u.endedAt).toBe(u.startedAt);
    expect(timesFrom('', '18:00', '19:00')).toBeNull();
  });
  it('moves the sets with the workout', () => {
    const m = moveWorkout({ ...w, endedAt: '2026-12-01T19:00:00.000Z' }, '2026-11-30T18:00:00.000Z', '2026-11-30T19:00:00.000Z');
    expect(m.entries[0].sets.map((s) => s.completedAt)).toEqual(['2026-11-30T18:10:00.000Z', '2026-11-30T18:40:00.000Z', null]);
  });
});

describe('3: easing back in on every day', () => {
  const t1 = template('t1', 'lib:A'), t2 = template('t2', 'lib:B');
  const d1 = (days: number, x = {}) => workout('a' + days, ago(days), [entry('lib:A', [set(100, 10), set(100, 10), set(100, 10)])], x);
  const d2 = (days: number, x = {}) => workout('b' + days, ago(days), [entry('lib:B', [set(80, 10), set(80, 10), set(80, 10)])], { templateId: 't2', name: 'Day 2', ...x });
  it('eases each day the first time it comes round, then not again', () => {
    expect(comebackFor(t1, [d2(14), d1(16)])).toMatchObject({ first: true });
    expect(comebackFor(t2, [d1(2, { eased: 'comeback' }), d2(16), d1(18)])).toMatchObject({ first: false, daysOff: 14 });
    expect(comebackFor(t1, [d1(2, { eased: 'comeback' }), d2(16), d1(18)])).toBeNull();
    expect(comebackFor(t2, [d2(1, { eased: 'comeback' }), d1(2, { eased: 'comeback' }), d2(16)])).toBeNull();
  });
  it('does not ease when there was no break, the first day back was at full weights, or the break is long past', () => {
    expect(comebackFor(t2, [d1(2), d2(5), d1(9)])).toBeNull();
    expect(comebackFor(t2, [d1(2), d2(16)])).toBeNull();
    expect(comebackFor(t2, [d1(30, { eased: 'comeback' }), d2(45)])).not.toBeNull(); // a new break
    expect(comebackFor(t2, [d1(1), d1(5), d1(12), d1(19), d1(29, { eased: 'comeback' }), d2(45)])).toBeNull();
  });
  it('starts the second day lighter, and gives the full weights back on request', async () => {
    await db.templates.bulkPut([t1, t2]);
    await db.workouts.bulkPut([d1(2, { eased: 'comeback' }), d2(16), d1(18)]);
    const w = await startWorkout(t2);
    expect(w.eased).toBe('comeback');
    expect(w.entries[0].sets[0].weightKg!).toBeLessThan(80);
    const full = await withFullWeights(w);
    expect(full.entries[0].sets.map((s) => s.weightKg)).toEqual([80, 80, 80]);
  });
  it('keeps what was already done when full weights are chosen part way', async () => {
    await db.templates.bulkPut([t1, t2]);
    await db.workouts.bulkPut([d1(2, { eased: 'comeback' }), d2(16)]);
    const w = await startWorkout(t2);
    w.entries[0].sets[0] = { ...w.entries[0].sets[0], weightKg: 71, reps: 9, done: true, carried: undefined };
    const full = await withFullWeights(w);
    expect(full.entries[0].sets.map((s) => s.weightKg)).toEqual([71, 80, 80]);
  });
});

describe('4: editing a past workout', () => {
  const w = workout('w', '2026-12-01T18:00:00.000Z', [entry('lib:A', [set(100, 5, { completedAt: '2026-12-01T18:10:00.000Z' })])]);
  it('leaves out empty sets and exercises, and keeps a set that has only a time', () => {
    const d = structuredClone(w);
    d.entries[0].sets.push(set(100, 4), set(null, null));
    d.entries.push(entry('lib:Plank', [hold(45)]), entry('lib:B', [set(null, null)]));
    const r = finishEdit(d);
    expect(r.entries.map((e) => e.sets.length)).toEqual([2, 1]);
    expect(r.endedAt).toBe(w.endedAt);
  });
  it('moves to the new date, and an hour typed in by hand still counts as a length', () => {
    const r = finishEdit(structuredClone(w), { startedAt: '2026-11-29T18:00:00.000Z', endedAt: '2026-11-29T19:00:00.000Z' });
    expect(r.startedAt).toBe('2026-11-29T18:00:00.000Z');
    expect(new Date(r.endedAt!).getTime() - new Date(r.startedAt).getTime()).toBe(3601_000);
    expect(r.entries[0].sets[0].completedAt).toBe('2026-11-29T18:10:00.000Z');
  });
});

describe('5 and 6: body weight and timed sets', () => {
  it('spots the exercises that are done for time', () => {
    const named = (name: string) => library.find((e) => e.name === name) as { name: string; category: string };
    for (const x of ['Plank', "Farmer's Walk"]) expect(guessTimed(named(x)), x).toBe(true);
    for (const x of ['Side Plank', 'Dead Hang', 'Wall Sit', 'Suitcase Carry', 'Isometric Neck Exercise']) expect(guessTimed({ name: x, category: 'strength' }), x).toBe(true);
    for (const x of ['Plank Shoulder Taps', 'Pullups', 'Barbell Squat', 'Hang Clean', 'Threshold Press', 'Household Row']) expect(guessTimed({ name: x, category: 'strength' }), x).toBe(false);
  });
  it('reads and writes seconds', () => {
    expect([fmtSec(45), fmtSec(60), fmtSec(95)]).toEqual(['45 s', '1:00', '1:35']);
    expect([secFromTarget('3 x 45 s'), secFromTarget('2 x 30-60 sec'), secFromTarget('3 x 8-12'), secFromTarget('3 x 10 slow')]).toEqual([45, 30, null, null]);
    expect(setText(hold(45), 'lb')).toBe('45 s');
    expect(setText(hold(45, 22.6796), 'lb')).toBe('50 lb × 45 s');
    expect(setText(set(null, 12), 'lb')).toBe('BW × 12');
    expect(rangeFor({ target: '3 x 30-60 s' } as never)).toBeNull();
  });
  it('switching to time keeps what is already ticked', () => {
    const e = entry('lib:A', [set(null, 10), set(null, 10, { done: false })]);
    setTimed(e, true);
    expect(e.sets.map((s) => s.reps)).toEqual([10, null]);
    expect(loggedAsTimed(e)).toBe(true);
  });
  it('keeps records for reps at body weight and for time', () => {
    const past = [workout('p', ago(9), [entry('lib:Pullups', [set(null, 8), set(null, 6)]), entry('lib:Plank', [hold(60), hold(40, 10)])])];
    expect(recordsFor('lib:Pullups', past)).toMatchObject({ bodyweightReps: 8, heaviestKg: null, best1RMKg: null });
    expect(recordsFor('lib:Plank', past)).toMatchObject({ longestSec: 60, heaviestTimedKg: 10 });
    const now = workout('n', ago(1), [
      entry('lib:Pullups', [set(null, 8), set(null, 9), set(null, 9), set(5, 5)]),
      entry('lib:Plank', [hold(60), hold(61), hold(50, 10), hold(30, 20)])
    ]);
    const prs = prsInWorkout(now, [...past, now]);
    const [p, k] = now.entries.map((e) => e.sets.map((s) => prs.get(s.id)));
    expect(p).toEqual([undefined, ['reps'], undefined, ['weight']]);
    expect(k).toEqual([undefined, ['time'], ['time'], ['weight']]);
  });
  it('compares holds by time and never seconds with reps', () => {
    expect(bestSet([hold(30), hold(50)])!.sec).toBe(50);
    const a = workout('a', ago(9), [entry('lib:Plank', [hold(40)])]);
    const b = workout('b', ago(1), [entry('lib:Plank', [hold(55)])]);
    expect(() => compareWorkout(b, [a, b])).not.toThrow();
  });
  it('charts a lift by what it is done in', () => {
    expect(metricsFor([set(null, 8), set(null, 9)])).toEqual({ can: ['reps'], best: 'reps' });
    expect(metricsFor([hold(30)])).toEqual({ can: ['time'], best: 'time' });
    expect(metricsFor([hold(30, 20)])).toEqual({ can: ['heaviest', 'time'], best: 'time' });
    expect(metricsFor([set(100, 5)])).toEqual({ can: ['1rm', 'heaviest', 'volume', 'reps'], best: '1rm' });
    expect(metricsFor([])).toMatchObject({ can: [] });
    expect(sessionValue([set(100, 5), set(100, 5), hold(30, 50)], 'volume', 2)).toBe(2000);
    expect(sessionValue([set(null, 5), hold(30)], 'reps')).toBe(5);
  });
  it('fills in the time from last time, and from the target the first time', async () => {
    const t = template('t1', 'lib:Plank');
    t.items[0].target = '3 x 45 s';
    await db.templates.put(t);
    const first = await startWorkout(t);
    expect(first.entries[0]).toMatchObject({ timed: true });
    expect(first.entries[0].sets.map((s) => [s.reps, s.sec])).toEqual([[null, 45], [null, 45], [null, 45]]);
    await db.workouts.clear();
    await db.workouts.put(workout('p', ago(3), [entry('lib:Plank', [hold(50), hold(48), hold(47)], { timed: true })]));
    expect((await startWorkout(t)).entries[0].sets.map((s) => s.sec)).toEqual([50, 48, 47]);
  });
  it('keeps times in backups and in the CSV', async () => {
    const t = template('t1', 'lib:Plank');
    t.items[0] = { ...t.items[0], timed: true, sets: [tset(null, { sec: 30 })] };
    await db.templates.put(t);
    await db.workouts.put(workout('p', ago(3), [entry('lib:Plank', [hold(50, 10)], { timed: true })]));
    const file = parseBackup(JSON.stringify(await buildBackup()));
    await db.workouts.clear();
    await db.templates.clear();
    await restoreBackup(file, 'merge');
    expect((await db.workouts.get('p'))!.entries[0]).toMatchObject({ timed: true, sets: [{ sec: 50, reps: null }] });
    expect((await db.templates.get('t1'))!.items[0]).toMatchObject({ timed: true, sets: [{ sec: 30 }] });
    const [head, row] = workoutsToCsv(await db.workouts.toArray(), () => 'Plank').trim().split('\n');
    expect(head.trim().endsWith('seconds')).toBe(true);
    expect(row.trim().endsWith('50')).toBe(true);
  });
});

describe('imported set times', () => {
  const csv = `Date,Title,Exercise,Set #,Reps,Weight,Time\n2025-03-01,Legs,Calf Hold,1,,90,10\n2025-03-01,Legs,Calf Hold,2,,90,12\n2025-03-01,Legs,Squat,1,5,225,`;
  const t = parseDelimited(csv);
  const g = guessMapping(t.headers);
  const { duration, ...rest } = g;
  const opts = (mapping: typeof g) => ({ mapping, unit: 'lb' as const, dateOrder: 'auto' as const, exerciseMap: new Map([['Calf Hold', 'lib:C'], ['Squat', 'lib:S']]), sourceLabel: 'caliber' });
  const now = buildWorkouts(t, opts({ ...rest, seconds: duration })).workouts;
  it('reads the time of a set', () => {
    expect(now[0].entries[0]).toMatchObject({ timed: true, sets: [{ sec: 10, reps: null }, { sec: 12, reps: null }] });
    expect(now[0].entries[1].timed).toBeUndefined();
    expect(now[0].entries[1].sets[0].sec).toBeUndefined();
  });
  it('fills in the times an earlier import left out, once, and nothing else', () => {
    const old = buildWorkouts(t, opts(rest)).workouts;
    expect(old[0].entries[0].sets[0].sec).toBeUndefined();
    // The exercise was merged into another one since.
    old[0].entries[0].exerciseId = 'lib:Other';
    old[0].notes = 'my note';
    const r = fillTimes(now, old);
    expect(r.sets).toBe(2);
    expect(r.workouts[0]).toMatchObject({ notes: 'my note', entries: [{ exerciseId: 'lib:Other', timed: true, sets: [{ sec: 10 }, { sec: 12 }] }, { exerciseId: 'lib:S' }] });
    expect(old[0].entries[0].sets[0].sec).toBeUndefined();
    expect(fillTimes(now, r.workouts).sets).toBe(0);
  });
  it('finds them by day and name when the ids differ, only where the weight matches', () => {
    const old = structuredClone(buildWorkouts(t, opts(rest)).workouts);
    old[0].id = 'x';
    old[0].entries.forEach((e) => e.sets.forEach((s, i) => (s.id = e.id + i)));
    old[0].entries[0].sets[1].weightKg = 20;
    expect(fillTimes(now, old).sets).toBe(1);
  });
});

describe('7: photos', () => {
  it('lists each photo of the exercises in your templates once', () => {
    const ex = [{ id: 'a', images: ['A/0.jpg', 'A/1.jpg'] }, { id: 'b', images: ['B/0.jpg'] }, { id: 'c', images: [], baseId: 'b' }, { id: 'd', images: ['data:image/png;base64,x'] }, { id: 'z', images: ['Z/0.jpg'] }];
    const t = (ids: string[], archived = false) => ({ archived, items: ids.map((exerciseId) => ({ id: exerciseId, exerciseId, restSec: 0, supersetId: null, notes: '', sets: [] })) });
    expect(photoUrls([t(['a', 'c', 'd', 'gone']), t(['a', 'b']), t(['z'], true)], ex)).toEqual(['A/0.jpg', 'A/1.jpg', 'B/0.jpg'].map((x) => IMAGE_BASE + x));
  });
});

describe('8: the real date for Apple Health', () => {
  const now = new Date('2026-12-10T12:00:00.000Z').getTime();
  const fresh = workout('f', '2026-12-10T11:15:00.000Z', [], { endedAt: '2026-12-10T12:00:00.000Z' });
  const old = workout('o', '2026-12-08T11:55:00.000Z', [], { endedAt: '2026-12-08T12:40:00.000Z' });
  it('sends plain minutes until the shortcut has the date steps', () => {
    expect(healthText(fresh, false, now)).toBe('45');
    expect(healthText(old, false, now)).toBe('45');
    expect(canHandOver(old, false, now)).toBe(false);
  });
  it('adds how long ago it started for older workouts once it has them', () => {
    expect(healthText(fresh, true, now)).toBe('45');
    expect(healthText(old, true, now)).toBe('45 2885');
    expect(canHandOver(old, true, now)).toBe(true);
    expect(shortcutUrl('X', old, true, now)).toContain('45%202885');
  });
  it('gives the shortcut the length first and the start last when it splits at spaces', () => {
    // Read back from the link, the way the shortcut gets it.
    const read = (w: typeof old) => {
      const parts = new URL(shortcutUrl('X', w, true, now)).searchParams.get('text')!.split(' ').map(Number);
      return { length: parts[0], started: new Date(now - parts[parts.length - 1] * 60000).toISOString() };
    };
    expect(read(old)).toEqual({ length: 45, started: old.startedAt });
    expect(read(fresh)).toEqual({ length: 45, started: fresh.startedAt });
  });
});
