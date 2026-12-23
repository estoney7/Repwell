import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { buildBackup, parseBackup, restoreBackup, BackupError } from '../src/lib/backup';
import { finishWorkout, makeEntry, nextInProgram, programQueue, restAfterSet, startWorkout, toggleSupersetWithNext, saveWorkout } from '../src/lib/workouts';
import type { Template, Workout } from '../src/lib/types';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

const tpl = (over: Partial<Template> = {}): Template => ({
  id: 't1', name: 'Day 1', notes: '', createdAt: '2026-01-01', updatedAt: '2026-01-01',
  items: [
    { id: 'i1', exerciseId: 'lib:a', restSec: 120, supersetId: null, notes: '', target: '3 x 1-6', sets: [{ reps: 5, weightKg: null, rpe: null, type: 'normal' }] },
    { id: 'i2', exerciseId: 'lib:b', restSec: 60, supersetId: 'g', notes: '', sets: [{ reps: 12, weightKg: 20, rpe: null, type: 'normal' }] },
    { id: 'i3', exerciseId: 'lib:c', restSec: 60, supersetId: 'g', notes: '', sets: [{ reps: 12, weightKg: null, rpe: null, type: 'normal' }] }
  ],
  ...over
});

describe('workouts', () => {
  it('starts from a template with fresh superset ids and carries the target', async () => {
    const w = await startWorkout(tpl());
    expect(w.entries).toHaveLength(3);
    expect(w.entries[0].target).toBe('3 x 1-6');
    expect(w.entries[1].supersetId).toBeTruthy();
    expect(w.entries[1].supersetId).not.toBe('g');
    expect(w.entries[1].supersetId).toBe(w.entries[2].supersetId);
  });

  it('rests only after the last exercise of a superset', async () => {
    const w = await startWorkout(tpl());
    expect(restAfterSet(w, w.entries[0].id)).toBe(120);
    expect(restAfterSet(w, w.entries[1].id)).toBe(0);
    expect(restAfterSet(w, w.entries[2].id)).toBe(60);
  });

  it('links and unlinks supersets', async () => {
    const w: Workout = await startWorkout();
    w.entries.push(await makeEntry('lib:a'), await makeEntry('lib:b'), await makeEntry('lib:c'));
    toggleSupersetWithNext(w, 0);
    toggleSupersetWithNext(w, 1);
    expect(new Set(w.entries.map((e) => e.supersetId)).size).toBe(1);
    toggleSupersetWithNext(w, 1);
    expect(w.entries[0].supersetId).toBe(w.entries[1].supersetId);
    expect(w.entries[2].supersetId).toBeNull();
  });

  it('autofills new entries from the last finished session', async () => {
    const w = await startWorkout();
    w.entries.push({ ...(await makeEntry('lib:a')), sets: [{ id: 's', type: 'normal', weightKg: 80, reps: 5, rpe: 8, done: true, completedAt: null }] });
    await finishWorkout(await saveWorkout(w), true);
    const next = await makeEntry('lib:a');
    expect(next.sets).toHaveLength(1);
    expect(next.sets[0]).toMatchObject({ weightKg: 80, reps: 5, done: false, rpe: null });
  });

  it('prefills from the last time the same template was done', async () => {
    const t = tpl();
    await db.templates.put(t);
    const done = (w: Workout, kg: number, reps: number) => {
      w.entries[0].sets = [{ id: 'x' + kg, type: 'normal', weightKg: kg, reps, rpe: null, done: true, completedAt: null }];
      return w;
    };
    // Same template, older; another workout, newer.
    const a = done(await startWorkout(t), 100, 4);
    a.startedAt = '2026-01-01T10:00:00Z';
    await finishWorkout(await saveWorkout(a), true);
    const b = await startWorkout();
    b.entries.push({ ...(await makeEntry('lib:a')), sets: [{ id: 'y', type: 'normal', weightKg: 60, reps: 10, rpe: null, done: true, completedAt: null }] });
    await finishWorkout(await saveWorkout(b), true);
    // Full weights: the January date would otherwise count as a break and ease this one (2.47).
    const next = await startWorkout(t, 'none');
    expect(next.entries[0].sets[0]).toMatchObject({ weightKg: 100, reps: 4, carried: true });
    // An exercise never done keeps the template numbers and is not flagged.
    expect(next.entries[2].sets[0]).toMatchObject({ reps: 12, weightKg: null, carried: false });
  });

  it('suggests the next template in a program and wraps round', async () => {
    const t1 = tpl({ id: 'p1', program: 'P', programOrder: 1 });
    const t2 = tpl({ id: 'p2', program: 'P', programOrder: 2 });
    expect(nextInProgram([t2, t1], [], 'P')?.id).toBe('p1');
    const done = (id: string, day: number) => ({ id: id + day, templateId: id, startedAt: `2026-01-0${day}`, endedAt: 'x' }) as Workout;
    expect(nextInProgram([t1, t2], [done('p1', 1)], 'P')?.id).toBe('p2');
    expect(nextInProgram([t1, t2], [done('p1', 1), done('p2', 2)], 'P')?.id).toBe('p1');
  });

  it('skips a day done out of order and starts a new round when all are done', () => {
    const t = (id: string, order: number) => ({ id, name: id, notes: '', items: [], program: 'P', programOrder: order, createdAt: '', updatedAt: '' });
    const days = [t('d1', 1), t('d2', 2), t('d3', 3), t('d4', 4)];
    const w = (id: string, n: number) => ({ id: 'w' + n, name: id, templateId: id, startedAt: `2026-01-0${n}T10:00:00Z`, endedAt: `2026-01-0${n}T11:00:00Z`, notes: '', entries: [], updatedAt: '' });
    // Did day 1, then day 3 early: day 2 is next, then day 4, then a new round.
    const hist = [w('d1', 1), w('d3', 2)];
    expect(nextInProgram(days, hist, 'P')?.id).toBe('d2');
    expect(programQueue(days, hist, 'P').slice(0, 3).map((x) => x.id)).toEqual(['d2', 'd4', 'd1']);
    expect(nextInProgram(days, [...hist, w('d2', 3), w('d4', 4)], 'P')?.id).toBe('d1');
    // Repeating a day starts a new round: d1, d2, d3 then d1 again suggests d2.
    expect(nextInProgram(days, [w('d1', 1), w('d2', 2), w('d3', 3), w('d1', 4)], 'P')?.id).toBe('d2');
  });
});

describe('backup', () => {
  it('round trips everything and merges without duplicates', async () => {
    await db.templates.put(tpl());
    const w = await startWorkout(tpl());
    w.entries[0].sets[0] = { ...w.entries[0].sets[0], weightKg: 100, reps: 5, done: true };
    await finishWorkout(w, true);
    const file = parseBackup(JSON.stringify(await buildBackup()));
    expect(file.counts).toEqual({ customExercises: 0, templates: 1, workouts: 1, gyms: 0, body: 0 });

    const r = await restoreBackup(file, 'merge');
    expect(r).toEqual({ added: 0, updated: 0, unchanged: 2 });
    await db.workouts.clear();
    const r2 = await restoreBackup(file, 'merge');
    expect(r2.added).toBe(1);
    expect((await db.workouts.toArray())[0].entries[0].sets[0].weightKg).toBe(100);
  });

  it('replace clears local data first and keeps a restore point', async () => {
    await db.templates.put(tpl({ id: 'old' }));
    const file = parseBackup(JSON.stringify({ format: 'repwell-backup', version: 1, data: { templates: [tpl({ id: 'new' })] } }));
    const before = await db.snapshots.count();
    await restoreBackup(file, 'replace');
    expect((await db.templates.toArray()).map((t) => t.id)).toEqual(['new']);
    expect(await db.snapshots.count()).toBe(before + 1);
  });

  it('rejects files that are not Repwell backups, with plain messages', () => {
    expect(() => parseBackup('not json')).toThrow(BackupError);
    expect(() => parseBackup('{"format":"other"}')).toThrow('not a Repwell backup');
    expect(() => parseBackup('{"format":"repwell-backup","version":99}')).toThrow('newer version');
    expect(() => parseBackup('{"format":"repwell-backup","version":1,"data":{"workouts":[{"name":"x"}]}}')).toThrow(BackupError);
  });
});

import { planDays } from '../src/lib/schedule';
describe('schedule', () => {
  const t = (id: string, order: number) => tpl({ id, name: id, program: 'P', programOrder: order });
  const ts = [t('d1', 1), t('d2', 2), t('d3', 3)];
  const done = (id: string, y: number, m: number, d: number) => ({ id: id + d, templateId: id, startedAt: new Date(y, m, d, 18).toISOString(), endedAt: 'x', entries: [] }) as unknown as Workout;
  const today = new Date(2026, 11, 12, 9);

  it('every other day from the last workout, rolling forward after a missed day', () => {
    // Last trained 3 days ago, so today is a training day with the next workout.
    const p = planDays({ mode: 'interval', program: 'P', intervalDays: 2, weekdays: [] }, ts, [done('d1', 2026, 11, 9)], today, 5);
    expect(p.map((x) => x.kind + (x.template?.id ?? ''))).toEqual(['traind2', 'rest', 'traind3', 'rest', 'traind1']);
  });
  it('shows a rest day after training yesterday', () => {
    const p = planDays({ mode: 'interval', program: 'P', intervalDays: 2, weekdays: [] }, ts, [done('d1', 2026, 11, 11)], today, 2);
    expect(p.map((x) => x.kind)).toEqual(['rest', 'train']);
  });
  it('marks today done and follows set weekdays', () => {
    const p = planDays({ mode: 'weekdays', program: 'P', intervalDays: 2, weekdays: [1, 3] }, ts, [done('d2', 2026, 11, 12)], today, 5);
    // Sat 12 done (d2), Sun rest, Mon 14 train d1 (first day not done this round), Tue rest, Wed 16 train d3
    expect(p.map((x) => x.kind + (x.template?.id ?? ''))).toEqual(['doned2', 'rest', 'traind1', 'rest', 'traind3']);
  });
});

describe('template changes on finish', () => {
  it('spots added, removed and reordered exercises and updates the template', async () => {
    const { diffFromTemplate, updateTemplateFromWorkout } = await import('../src/lib/workouts');
    const t = tpl({ program: 'P', programOrder: 3 });
    await db.templates.put(t);
    const w = await startWorkout(t);
    expect(diffFromTemplate(t, w)).toBeNull();
    // Swap b for d, move c first.
    w.entries = [w.entries[2], w.entries[0], { ...(await makeEntry('lib:d')) }];
    w.entries[0].supersetId = null;
    const d = diffFromTemplate(t, w)!;
    expect(d).toEqual({ added: ['lib:d'], removed: ['lib:b'], reordered: true });
    const u = await updateTemplateFromWorkout(t, w);
    expect(u.items.map((i) => i.exerciseId)).toEqual(['lib:c', 'lib:a', 'lib:d']);
    expect(u.items[1].target).toBe('3 x 1-6');
    expect(u).toMatchObject({ id: 't1', name: 'Day 1', program: 'P', programOrder: 3 });
    expect((await db.templates.get('t1'))!.items).toHaveLength(3);
  });
});

describe('same exercise twice in a workout', () => {
  it('each copy picks up its own numbers from last time', async () => {
    const { lastEntryFor } = await import('../src/lib/workouts');
    const t = tpl({ items: [
      { id: 'i1', exerciseId: 'lib:a', restSec: 60, supersetId: null, notes: '', sets: [{ reps: 10, weightKg: null, rpe: null, type: 'normal' }] },
      { id: 'i2', exerciseId: 'lib:b', restSec: 60, supersetId: null, notes: '', sets: [{ reps: 10, weightKg: null, rpe: null, type: 'normal' }] },
      { id: 'i3', exerciseId: 'lib:a', restSec: 60, supersetId: null, notes: '', sets: [{ reps: 10, weightKg: null, rpe: null, type: 'normal' }] }
    ] });
    const w1 = await startWorkout(t);
    w1.entries[0].sets[0] = { ...w1.entries[0].sets[0], weightKg: 100, reps: 12, done: true };
    w1.entries[1].sets[0] = { ...w1.entries[1].sets[0], weightKg: 20, reps: 10, done: true };
    w1.entries[2].sets[0] = { ...w1.entries[2].sets[0], weightKg: 60, reps: 15, done: true };
    await finishWorkout(w1, true);
    const w2 = await startWorkout(t);
    expect(w2.entries[0].sets[0].weightKg).toBe(100);
    expect(w2.entries[2].sets[0].weightKg).toBe(60);
    expect(w2.entries[2].sets[0].reps).toBe(15);
    expect((await lastEntryFor('lib:a', w2.id, t.id, 1))?.entry.sets[0].weightKg).toBe(60);
  });
});

describe('same exercise in two program days', () => {
  it('a day only carries its own numbers, and names where others came from', async () => {
    const { lastEntryFor } = await import('../src/lib/workouts');
    const item = (reps: number) => ({ id: 'i1', exerciseId: 'lib:a', restSec: 60, supersetId: null, notes: '', sets: [{ reps, weightKg: null, rpe: null, type: 'normal' as const }] });
    const strength = tpl({ id: 'ts', name: 'Day 1: Strength', items: [item(5)] });
    const hyper = tpl({ id: 'th', name: 'Day 5: Hypertrophy', items: [item(12)] });
    await db.templates.bulkPut([strength, hyper]);
    const s1 = await startWorkout(strength);
    s1.entries[0].sets[0] = { ...s1.entries[0].sets[0], weightKg: 140, reps: 5, done: true };
    await finishWorkout(s1, true);
    // Hypertrophy never done: template numbers, not the strength weight.
    const h1 = await startWorkout(hyper);
    expect(h1.entries[0].sets[0].weightKg).toBeNull();
    expect(h1.entries[0].sets[0].reps).toBe(12);
    expect((await lastEntryFor('lib:a', h1.id, hyper.id))?.other).toBe(true);
    // Marked as another day only when both are in the same program.
    expect((await lastEntryFor('lib:a', h1.id, hyper.id))?.otherDay).toBeUndefined();
    await db.templates.bulkPut([{ ...strength, program: 'P' }, { ...hyper, program: 'P' }]);
    expect((await lastEntryFor('lib:a', h1.id, hyper.id))?.otherDay).toBe(true);
    h1.entries[0].sets[0] = { ...h1.entries[0].sets[0], weightKg: 90, reps: 12, done: true };
    await finishWorkout(h1, true);
    // Strength done again later: hypertrophy still carries its own 90.
    const s2 = await startWorkout(strength);
    expect(s2.entries[0].sets[0].weightKg).toBe(140);
    s2.entries[0].sets[0] = { ...s2.entries[0].sets[0], weightKg: 145, reps: 5, done: true };
    await finishWorkout(s2, true);
    const h2 = await startWorkout(hyper);
    expect(h2.entries[0].sets[0].weightKg).toBe(90);
    expect((await lastEntryFor('lib:a', h2.id, hyper.id))?.other).toBeUndefined();
  });

  it('an imported workout with the same name counts as that day', async () => {
    const { lastEntryFor } = await import('../src/lib/workouts');
    const hyper = tpl({ id: 'th2', name: 'Day 5: Hypertrophy' });
    await db.templates.put(hyper);
    const w = await startWorkout(hyper);
    w.entries[0].sets[0] = { ...w.entries[0].sets[0], weightKg: 77, reps: 10, done: true };
    await finishWorkout(w, true);
    await db.workouts.update(w.id, { templateId: null, name: 'day 5:  hypertrophy' });
    const r = await lastEntryFor('lib:a', undefined, hyper.id);
    expect(r?.other).toBeUndefined();
    expect(r?.entry.sets[0].weightKg).toBe(77);
  });
});

describe('supersets when moving exercises', () => {
  const row = (id: string, g: string | null) => ({ id, supersetId: g });
  it('letters groups in order', async () => {
    const { supersetTags } = await import('../src/lib/workouts');
    expect(supersetTags([row('a', 'x'), row('b', 'x'), row('c', null), row('d', 'y'), row('e', 'y'), row('f', 'y')])).toEqual(['A1', 'A2', null, 'B1', 'B2', 'B3']);
  });
  it('joins when dropped inside, leaves when dragged away, keeps when moved within', async () => {
    const { moveWithSupersets } = await import('../src/lib/workouts');
    const list = [row('a', 'x'), row('b', 'x'), row('c', null), row('d', null)];
    // c dropped between a and b joins x.
    expect(moveWithSupersets(list, 2, 1).map((r) => r.supersetId)).toEqual(['x', 'x', 'x', null]);
    // b dragged to the end leaves x, and x with one exercise is dissolved.
    expect(moveWithSupersets(list, 1, 3).map((r) => [r.id, r.supersetId])).toEqual([['a', null], ['c', null], ['d', null], ['b', null]]);
    // a moved below b stays in x.
    expect(moveWithSupersets(list, 0, 1).map((r) => [r.id, r.supersetId])).toEqual([['b', 'x'], ['a', 'x'], ['c', null], ['d', null]]);
    // the original list is not changed.
    expect(list[2].supersetId).toBeNull();
  });
});

describe('compare with last time', () => {
  const set = (w: number | null, r: number, done = true, type: 'normal' | 'warmup' = 'normal') => ({ id: Math.random().toString(), type, weightKg: w, reps: r, rpe: null, done, completedAt: null });
  it('compares the best working sets, heaviest first', async () => {
    const { compareWithLast } = await import('../src/lib/summary');
    expect(compareWithLast([set(100, 8), set(105, 5)], [set(100, 10)])).toEqual({ weightKg: 5, reps: -5 });
    expect(compareWithLast([set(100, 10)], [set(100, 8), set(60, 20, true, 'warmup')])).toEqual({ weightKg: 0, reps: 2 });
    expect(compareWithLast([set(100, 10, false)], [set(100, 8)])).toBeNull();
    expect(compareWithLast([set(100, 10)], [])).toBeNull();
  });
});
