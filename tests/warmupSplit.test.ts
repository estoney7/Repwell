import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { PACK1_WARMUPS, splitPackWarmups } from '../src/lib/migrations';
import { compareWorkout } from '../src/lib/summary';
import type { LoggedSet, SetType, Template, TemplateItem, Workout, WorkoutEntry } from '../src/lib/types';
import { findPastWarmups } from '../src/lib/warmups';
import { finishedWorkouts, lastEntryFor, makeEntry, startWorkout } from '../src/lib/workouts';

const [OLD, WARM] = Object.entries(PACK1_WARMUPS)[0];
const X = 'lib:Lift';
const plan = (type: SetType) => ({ reps: null, weightKg: null, rpe: null, type });
const item = (over: Partial<TemplateItem> = {}): TemplateItem => ({
  id: OLD, exerciseId: X, restSec: 180, supersetId: null, notes: 'mine', target: 'Warmup 2 x 10-15 (rest 1 min), then 2 x 2-4 working (rest 3 min)',
  sets: [plan('warmup'), plan('warmup'), plan('normal'), plan('normal')], ...over
});
const tpl = (items: TemplateItem[]): Template => ({ id: 't', name: 'Day', notes: '', createdAt: '', updatedAt: '2026-12-12', items });
let n = 0;
const s = (type: SetType, weightKg: number, reps: number): LoggedSet => ({ id: `s${++n}`, type, weightKg, reps, rpe: null, done: true, completedAt: null });
const entry = (...sets: LoggedSet[]): WorkoutEntry => ({ id: `e${++n}`, exerciseId: X, restSec: 60, supersetId: null, notes: '', sets });
const wk = (day: number, ...entries: WorkoutEntry[]): Workout => ({ id: `w${day}`, name: 'Day', templateId: 't', startedAt: `2026-12-${day}T10:00:00Z`, endedAt: `2026-12-${day}T11:00:00Z`, notes: '', updatedAt: '', entries });
const nums = (w: Workout) => w.entries.map((e) => e.sets.map((x) => `${x.type[0]}${x.weightKg}x${x.reps}`).join(' '));

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('splitting combined warm ups', () => {
  it('splits in place, keeps edits, and only once', async () => {
    const before = { ...item(), id: 'a' };
    await db.templates.put(tpl([before, item({ repRange: { low: 3, high: 5 }, sets: [...item().sets, plan('normal')] }), { ...before, id: 'b' }]));
    const logged = wk(10, entry(s('warmup', 40, 10), s('normal', 100, 3)));
    await db.workouts.put(logged);
    expect(await splitPackWarmups()).toBe(1);
    const t = (await db.templates.get('t'))!;
    expect(t.items.map((i) => i.id)).toEqual(['a', WARM, OLD, 'b']);
    expect(t.items[1]).toMatchObject({ exerciseId: X, notes: 'mine', restSec: 90, target: 'Warm up: 2 x 10-15, rest 1 min' });
    expect(t.items[1].repRange).toBeUndefined();
    expect(t.items[1].sets.map((x) => x.type)).toEqual(['warmup', 'warmup']);
    expect(t.items[2]).toMatchObject({ restSec: 180, target: 'Working sets: 2 x 2-4, rest 3 min', repRange: { low: 3, high: 5 } });
    expect(t.items[2].sets.map((x) => x.type)).toEqual(['normal', 'normal', 'normal']);
    expect(await db.workouts.get(logged.id)).toEqual(logged);
    expect(await splitPackWarmups()).toBe(0);
  });

  it('leaves reworded, superset and warm-up-free items alone, and waits for a running workout', async () => {
    for (const over of [{ target: 'My own plan' }, { supersetId: 'g' }, { sets: [plan('normal')] }]) {
      await db.templates.put(tpl([item(over)]));
      expect(await splitPackWarmups()).toBe(0);
    }
    await db.templates.put(tpl([item()]));
    await db.workouts.put({ ...wk(10, entry()), endedAt: null });
    expect(await splitPackWarmups()).toBe(0);
    await db.workouts.clear();
    expect(await splitPackWarmups()).toBe(1);
  });
});

describe('history with warm ups on their own', () => {
  const start = async (...past: Workout[]) => {
    await db.workouts.clear();
    await db.workouts.bulkPut(past);
    const w = await startWorkout((await db.templates.get('t'))!, 'none');
    return nums(w);
  };
  beforeEach(async () => {
    await db.templates.put(tpl([item()]));
    await splitPackWarmups();
  });

  it('fills both parts from an old combined session, then from split ones', async () => {
    const old = wk(10, entry(s('warmup', 40, 10), s('warmup', 60, 10), s('normal', 100, 3), s('normal', 105, 2)));
    expect(await start(old)).toEqual(['w40x10 w60x10', 'n100x3 n105x2']);
    const split = wk(12, entry(s('warmup', 45, 9), s('warmup', 65, 9)), entry(s('normal', 110, 3), s('normal', 115, 1)));
    expect(await start(old, split)).toEqual(['w45x9 w65x9', 'n110x3 n115x1']);
  });

  it('uses the newest working sets when the warm ups were skipped that day', async () => {
    const full = wk(10, entry(s('warmup', 40, 10)), entry(s('normal', 100, 3), s('normal', 100, 3)));
    const skipped = wk(12, entry(s('normal', 120, 2), s('normal', 120, 2)));
    expect(await start(full, skipped)).toEqual(['w40x10 w40x10', 'n120x2 n120x2']);
    const c = compareWorkout(skipped, [full]);
    expect(c.exercises[0]).toMatchObject({ trend: 'up', before: { weightKg: 100 } });
  });

  it('gives working sets, not warm ups, wherever else the exercise is used', async () => {
    await db.workouts.put(wk(10, entry(s('warmup', 40, 10)), entry(s('normal', 100, 3))));
    expect((await lastEntryFor(X))!.entry.sets[0].weightKg).toBe(100);
    expect((await makeEntry(X)).sets.map((x) => [x.type, x.weightKg])).toEqual([['normal', 100]]);
    expect(findPastWarmups(await finishedWorkouts(), X)).toMatchObject({ workKg: 100, sets: [{ weightKg: 40, reps: 10 }] });
  });
});
