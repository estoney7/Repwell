/* eslint-disable */
declare const process: { env: Record<string, string | undefined> };
declare const Buffer: { from(s: string, e?: string): { toString(e: string): string; length: number } };
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, getSettings, saveSettings } from '../src/lib/db';
import { buildBackup, parseBackup, restoreBackup } from '../src/lib/backup';
import { cloudBackup, cloudDaily, connectCloud, getCloud, restoreFromCloud, setCloud } from '../src/lib/cloud';
import { activeWorkout, finishWorkout, keepRescueCopy, lastEntryFor, restAfterSet, startWorkout } from '../src/lib/workouts';
import { SaveQueue } from '../src/lib/saveQueue';
import { deloadOn, progressionHint } from '../src/lib/progression';
import { localDay } from '../src/lib/body';
import { usesBarbell } from '../src/lib/load';
import { averageMs, estimateTemplate, knownMs, timeByWorkout } from '../src/lib/duration';
import { compareWorkout } from '../src/lib/summary';
import { weekStreak } from '../src/lib/streak';
import { addDays, daysBetween, monthKey } from '../src/lib/weeks';
import { formatWeight } from '../src/lib/calc';
import { buildWorkouts } from '../src/lib/importer';
import library from '../src/data/exercises.json';
import type { LoggedSet, Template, Workout } from '../src/lib/types';

// Checks for the problems found in the December 2026 review (2.46).

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal('dispatchEvent', () => true);
const realTZ = process.env.TZ;
afterAll(() => void (process.env.TZ = realTZ));

let n = 0;
const set = (kg: number | null, reps: number | null, done = true, type: LoggedSet['type'] = 'normal'): LoggedSet => ({ id: 's' + n++, type, weightKg: kg, reps, rpe: null, done, completedAt: done ? '2026-12-01T12:00:00Z' : null });
const entry = (id: string, exerciseId: string, sets: LoggedSet[], supersetId: string | null = null) => ({ id, exerciseId, restSec: 60, supersetId, notes: '', sets });
const workout = (id: string, startedAt: string, min: number, x: Partial<Workout> = {}): Workout => ({
  id, name: 'Day 1', templateId: 't1', gymId: null, startedAt, endedAt: new Date(new Date(startedAt).getTime() + min * 60000).toISOString(), notes: '', entries: [entry('e' + id, 'lib:A', [set(100, 12), set(100, 12), set(100, 12)])], updatedAt: startedAt, ...x
});
const template: Template = {
  id: 't1', name: 'Day 1', notes: '', createdAt: '2026-01-01', updatedAt: '2026-01-01',
  items: [{ id: 'i1', exerciseId: 'lib:A', restSec: 60, supersetId: null, notes: '', repRange: { low: 8, high: 12 }, sets: [1, 2, 3].map(() => ({ reps: 10, weightKg: null, rpe: null, type: 'normal' as const })) }]
};

beforeEach(async () => {
  store.clear();
  await Promise.all([db.workouts.clear(), db.templates.clear(), db.settings.clear(), db.snapshots.clear(), db.gyms.clear(), db.customExercises.clear(), db.body.clear()]);
});

describe('saving during a workout', () => {
  it('one failed write does not stop later ones', async () => {
    const written: number[] = [];
    let fail = 1;
    const states: boolean[] = [];
    const q = new SaveQueue<number>(async (x) => { if (fail-- > 0) throw new Error('lost'); written.push(x); }, (f) => states.push(f), [1, 1], 5);
    q.push(1);
    q.push(2);
    await q.flush();
    expect(written[written.length - 1]).toBe(2);
    expect(states).toEqual([]); // a single hiccup is not worth a warning
  });

  it('warns when the phone keeps refusing, then recovers by itself with the newest version', async () => {
    const written: number[] = [];
    let down = true;
    const states: [boolean, number][] = [];
    const q = new SaveQueue<number>(async (x) => { if (down) throw new Error('lost'); written.push(x); }, (f, x) => states.push([f, x]), [1, 1], 5);
    q.push(1);
    q.push(2);
    await expect(q.flush()).rejects.toThrow();
    expect(states[states.length - 1]).toEqual([true, 2]);
    down = false;
    await new Promise((r) => setTimeout(r, 40));
    expect(written).toEqual([2]);
    expect(states[states.length - 1][0]).toBe(false);
  });

  it('a rescue copy newer than the saved one is picked up, a stale or finished one is not', async () => {
    const live = { ...workout('live', '2026-12-20T12:00:00Z', 0), endedAt: null, updatedAt: '2026-12-20T12:00:00Z' };
    await db.workouts.put(live);
    keepRescueCopy({ ...live, notes: 'newer' });
    expect((await activeWorkout())?.notes).toBe('newer');
    expect(store.size).toBe(0);
    await db.workouts.put({ ...live, endedAt: '2026-12-20T13:00:00Z' });
    keepRescueCopy({ ...live, notes: 'late' });
    expect(await activeWorkout()).toBeUndefined();
  });

  it('finishes even when the restore point cannot be made', async () => {
    const w = await startWorkout(template);
    w.entries[0].sets.forEach((s) => { s.done = true; s.weightKg = 50; });
    const add = vi.spyOn(db.snapshots, 'add').mockRejectedValueOnce(new Error('full') as never);
    expect((await finishWorkout(w, true)).endedAt).toBeTruthy();
    expect((await db.workouts.get(w.id))?.endedAt).toBeTruthy();
    add.mockRestore();
  });

  it('never starts a second workout over a running one', async () => {
    const a = await startWorkout(template);
    const b = await startWorkout(template);
    expect(b.id).toBe(a.id);
    expect(await db.workouts.count()).toBe(1);
  });
});

describe('GitHub backup safety', () => {
  let file: { content: string; sha: string; size: number } | null = null;
  const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
  beforeEach(() => {
    file = null;
    vi.stubGlobal('fetch', async (_url: string, init: { method?: string; body?: string } = {}) => {
      if ((init.method ?? 'GET') === 'GET') return file ? new Response(JSON.stringify({ ...file, encoding: 'base64' })) : new Response('{}', { status: 404 });
      const body = JSON.parse(init.body!);
      if (file && body.sha !== file.sha) return new Response('{}', { status: 409 });
      file = { content: body.content, sha: 'sha' + ++n, size: Buffer.from(body.content, 'base64').length };
      return new Response('{}');
    });
  });
  const fillGitHub = async (count: number) => {
    await db.workouts.bulkPut(Array.from({ length: count }, (_, i) => workout('w' + i, new Date(Date.UTC(2026, 9, 1 + i)).toISOString(), 55)));
    await saveSettings({ theme: 'light', loadCount: { a: 2 }, deloadUntil: null });
    const b = JSON.stringify(await buildBackup(), null, 1);
    file = { content: b64(b), sha: 'good', size: b.length };
    await db.workouts.clear();
    await db.settings.clear();
  };

  it('connecting an empty phone leaves the good backup alone and offers it back', async () => {
    await fillGitHub(20);
    expect(await connectCloud({ repo: 'me/b', token: 'k' })).toBe('blocked');
    expect(await cloudBackup()).toBe('blocked');
    expect(file!.sha).toBe('good');
    const r = await restoreFromCloud('merge');
    expect(r.settings).toBe(true);
    expect((await getSettings()).theme).toBe('light');
    expect(await db.workouts.count()).toBe(20);
    expect(getCloud()?.blocked).toBe(false);
    expect(await cloudBackup(true)).toBe('saved');
  });

  it('does not write a far smaller backup over the one on GitHub unless told to', async () => {
    await fillGitHub(20);
    setCloud({ repo: 'me/b', token: 'k' });
    await db.workouts.put(workout('only', '2026-12-20T12:00:00Z', 50));
    expect(await cloudBackup(true)).toBe('blocked');
    expect(file!.sha).toBe('good');
    expect(await cloudBackup(true, true)).toBe('saved');
  });

  it('connects and saves straight away when nothing is missing here', async () => {
    await db.workouts.put(workout('a', '2026-12-20T12:00:00Z', 50));
    expect(await connectCloud({ repo: 'me/b', token: 'k' })).toBe('saved');
    expect(await connectCloud({ repo: 'me/b', token: 'k2' })).toBe('saved');
  });

  it('tries again on the next open after a failed or cut off backup, not a day later', async () => {
    await db.workouts.put(workout('a', '2026-12-20T12:00:00Z', 50));
    const lastAt = new Date().toISOString();
    const opened = async (x: object) => {
      file = null;
      setCloud({ repo: 'me/b', token: 'k', lastAt, ...x });
      cloudDaily();
      await new Promise((r) => setTimeout(r, 30));
      return file !== null;
    };
    expect(await opened({})).toBe(false);
    expect(await opened({ lastError: 'Could not reach GitHub.' })).toBe(true);
    expect(await opened({ pending: true })).toBe(true);
  });

  it('leaves settings alone on a phone that already has workouts, and for program packs', async () => {
    await saveSettings({ theme: 'light' });
    await db.workouts.put(workout('a', '2026-12-20T12:00:00Z', 50));
    const b = parseBackup(JSON.stringify(await buildBackup()));
    await saveSettings({ theme: 'black' });
    expect((await restoreBackup(b, 'merge')).settings).toBeFalsy();
    expect((await getSettings()).theme).toBe('black');
    await db.workouts.clear();
    const pack = parseBackup(JSON.stringify({ format: 'repwell-backup', version: 1, data: { templates: [template] } }));
    await restoreBackup(pack, 'merge');
    expect((await getSettings()).theme).toBe('black');
  });
});

describe('light sessions do not become the new normal', () => {
  const run = async (ease?: 'deload' | 'comeback', kg?: number) => {
    const w = await startWorkout(template, ease);
    const start = w.entries[0].sets.map((s) => s.weightKg);
    w.entries[0].sets.forEach((s) => { s.done = true; if (kg) s.weightKg = kg; });
    await finishWorkout(w, true);
    await new Promise((r) => setTimeout(r, 3)); // keep start times apart
    return start;
  };
  beforeEach(async () => {
    await saveSettings({ unit: 'kg', weightStep: 2.5 });
    await db.templates.put(template);
    await db.workouts.put(workout('w0', '2026-12-01T12:00:00Z', 60));
  });

  it('deloads from the full weight every time and goes back to it after', async () => {
    expect(await run('deload')).toEqual([90, 90]);
    expect(await run('deload')).toEqual([90, 90]);
    const last = await lastEntryFor('lib:A', undefined, 't1');
    expect(last!.workout.id).toBe('w0');
    expect(progressionHint({ low: 8, high: 12 }, last!.entry.sets, 2.5)?.toKg).toBe(102.5);
    expect(await run()).toEqual([100, 100, 100]);
  });

  it('keeps a light day that ended up as heavy as the full one', async () => {
    await run('comeback', 105);
    expect(await run()).toEqual([105, 105, 105]);
  });

  it('uses the light one when there is nothing else', async () => {
    await db.workouts.clear();
    await db.workouts.put({ ...workout('w1', '2026-12-05T12:00:00Z', 60), eased: 'deload' });
    expect((await lastEntryFor('lib:A', undefined, 't1'))!.workout.id).toBe('w1');
  });

  it('a deload week applies wherever a template is started, and only until its last day', async () => {
    await saveSettings({ deloadUntil: localDay() });
    const w = await startWorkout(template);
    expect(w.eased).toBe('deload');
    expect(w.entries[0].sets.map((s) => s.weightKg)).toEqual([90, 90]);
    expect(deloadOn('2026-12-20', new Date(2026, 11, 20, 23))).toBe(true);
    expect(deloadOn('2026-12-20', new Date(2026, 11, 21, 0, 1))).toBe(false);
  });

  it('the summary compares with the last full session', () => {
    const now = workout('now', '2026-12-20T12:00:00Z', 60);
    const full = workout('full', '2026-12-01T12:00:00Z', 60);
    const light = { ...workout('light', '2026-12-10T12:00:00Z', 40), eased: 'deload' as const };
    expect(compareWorkout(now, [light, full]).previous?.id).toBe('full');
  });
});

describe('bar plates only for barbell lifts', () => {
  const lib = (name: string) => ({ ...(library as { name: string; equipment: string }[]).find((e) => e.name === name)!, source: 'library' as const });
  it('goes by equipment', () => {
    for (const x of ['Barbell Squat', 'Barbell Deadlift', 'Barbell Bench Press - Medium Grip']) expect(usesBarbell(lib(x)), x).toBe(true);
    for (const x of ['Dumbbell Bench Press', 'Goblet Squat', 'Hack Squat', 'Smith Machine Squat', 'Cable Deadlifts', 'Trap Bar Deadlift', 'Bodyweight Squat']) expect(usesBarbell(lib(x)), x).toBe(false);
  });
  it('judges only your own "other" exercises by name', () => {
    const own = (name: string, equipment = 'other') => ({ name, equipment, source: 'custom' as const });
    expect(usesBarbell(own('Paused Back Squat'))).toBe(true);
    expect(usesBarbell(own('DB Bench Press'))).toBe(false);
    expect(usesBarbell(own('Landmine Press', 'barbell'))).toBe(false);
  });
});

describe('workout length', () => {
  const imported = (id: string, day: string, min: number) => ({ ...workout(id, day, min, { templateId: null, name: 'Legs' }), entries: [entry('e', 'lib:A', [1, 2, 3].map(() => ({ ...set(100, 10), completedAt: null })))] });
  it('an import with dates only has no known length, old or new', () => {
    expect(knownMs(imported('a', '2026-10-28T16:00:00Z', 60))).toBeNull();
    expect(knownMs(imported('b', '2026-10-28T16:00:00Z', 62))).toBe(62 * 60000);
    expect(knownMs(workout('c', '2026-10-28T16:00:00Z', 60))).toBe(60 * 60000);
    const t = { headers: ['Date', 'Title', 'Exercise', 'Reps', 'Weight'], rows: [['2026-10-28', 'Legs', 'Squat', '5', '100']] };
    const r = buildWorkouts(t as never, { mapping: { date: 0, workout: 1, exercise: 2, reps: 3, weight: 4 }, unit: 'lb', dateOrder: 'ymd', sourceLabel: 'x', exerciseMap: new Map([['Squat', 'lib:A']]) } as never);
    expect(knownMs(r.workouts[0])).toBeNull();
  });
  it('made up hours stay out of the averages, the list and the estimate', () => {
    const now = new Date('2026-12-20T12:00:00Z').getTime();
    const ws = [imported('a', '2026-12-10T12:00:00Z', 60), imported('b', '2026-12-09T12:00:00Z', 60), imported('c', '2026-12-08T12:00:00Z', 60)];
    expect(averageMs(ws)).toBeNull();
    expect(timeByWorkout(ws, [], 6, 180, now)).toEqual([]);
    expect(estimateTemplate(template, ws)!.basis).toBe('plan');
  });
  it('a workout left open overnight does not skew the average', () => {
    expect(averageMs([workout('a', '2026-12-10T12:00:00Z', 60), workout('b', '2026-12-11T12:00:00Z', 14 * 60)])).toBe(60 * 60000);
  });
});

describe('rest after a set', () => {
  const w = (entries: Workout['entries']) => ({ ...workout('w', '2026-12-20T12:00:00Z', 0), endedAt: null, entries });
  it('rests in a superset once the exercises after it have no sets left', () => {
    const a = entry('a', 'A', [set(1, 1), set(1, 1), set(1, 1, false), set(1, 1, false)], 'g');
    const b = entry('b', 'B', [set(1, 1), set(1, 1)], 'g');
    expect(restAfterSet(w([a, b]), 'a', a.sets[2].id)).toBe(60);
    b.sets[1].done = false;
    expect(restAfterSet(w([a, b]), 'a', a.sets[2].id)).toBe(0);
  });
  it('does not start a rest after the last set of the workout', () => {
    const a = entry('a', 'A', [set(1, 1), set(1, 1, false)]);
    expect(restAfterSet(w([a]), 'a', a.sets[1].id)).toBe(0);
  });
});

it('an exercise done twice in a day is compared copy by copy', () => {
  const two = (id: string, day: string, x: number, y: number) => workout(id, day, 60, { entries: [entry('1' + id, 'lib:A', [set(x, 5)]), entry('2' + id, 'lib:A', [set(y, 12)])] });
  const c = compareWorkout(two('now', '2026-12-20T12:00:00Z', 100, 60), [two('old', '2026-12-10T12:00:00Z', 100, 60)]);
  expect(c.exercises.map((x) => x.trend)).toEqual(['same', 'same']);
  expect(new Set(c.exercises.map((x) => x.entryId)).size).toBe(2);
});

it('quarter weights are shown in full', () => {
  expect(formatWeight(21.25, 'kg')).toBe('21.25');
  expect(formatWeight(1.25, 'kg')).toBe('1.25');
  expect(formatWeight(185 * 0.45359237, 'lb')).toBe('185');
  expect(formatWeight(185 * 0.45359237, 'kg')).toBe('83.9');
  expect(formatWeight(27.5 * 0.45359237, 'lb')).toBe('27.5');
});

it('two settings changed at the same moment both stick', async () => {
  await Promise.all([saveSettings({ theme: 'light' }), saveSettings({ weightStep: 10 })]);
  expect(await getSettings()).toMatchObject({ theme: 'light', weightStep: 10 });
});

describe('dates in Ontario time', () => {
  beforeEach(() => void (process.env.TZ = 'America/Toronto'));
  const at = (y: number, m: number, d: number, h = 18) => ({ startedAt: new Date(y, m - 1, d, h).toISOString() });
  it('the streak survives both clock changes', () => {
    expect(weekStreak([at(2026, 10, 21), at(2026, 10, 28)], new Date(2026, 10, 3, 12))).toBe(2);
    expect(weekStreak([at(2027, 3, 3), at(2027, 3, 10)], new Date(2027, 2, 16, 12))).toBe(2);
  });
  it('an evening workout on the last day of a month stays in that month', () => {
    expect(monthKey('2026-12-01T02:00:00.000Z')).toBe('2026-11');
  });
  it('days are counted by the calendar, not in 24 h blocks', () => {
    expect(daysBetween(new Date(2027, 2, 13, 22), new Date(2027, 2, 15, 6))).toBe(2);
    expect(addDays(new Date(2027, 2, 15), -7).getDate()).toBe(8);
    expect(addDays(new Date(2027, 2, 15), -7).getHours()).toBe(0);
  });
});
