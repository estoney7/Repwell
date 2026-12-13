import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { relinkPackExercises } from '../src/lib/migrations';
import type { Exercise, Template, Workout } from '../src/lib/types';

const SWAPPED = '38fd18ca-5282-56b4-a51d-e1784880e97d';
const LINKED = 'a8d65616-8a7a-52cb-97d6-51e5f6848f7c';
const cx = (id: string, name: string): Exercise => ({ id, name, category: 'strength', equipment: 'other', primaryMuscles: ['chest'], secondaryMuscles: [], instructions: [], images: [], source: 'custom' });

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('linking program exercises to the library', () => {
  it('moves logged sets and templates, keeps the program name, links variations', async () => {
    await db.customExercises.bulkPut([cx(SWAPPED, 'Program Dips'), cx(LINKED, 'Program Thrust')]);
    const set = { id: 's1', type: 'normal' as const, weightKg: 20, reps: 10, rpe: null, done: true, completedAt: null };
    const w: Workout = { id: 'w1', name: 'Day', templateId: 't1', startedAt: '2026-12-01T10:00:00Z', endedAt: '2026-12-01T11:00:00Z', notes: '', updatedAt: '', entries: [{ id: 'e1', exerciseId: SWAPPED, restSec: 60, supersetId: null, notes: '', sets: [set] }, { id: 'e2', exerciseId: LINKED, restSec: 60, supersetId: null, notes: '', sets: [set] }] };
    const t: Template = { id: 't1', name: 'Day', notes: '', createdAt: '', updatedAt: '', items: [{ id: 'i1', exerciseId: SWAPPED, restSec: 60, supersetId: null, notes: 'Swap options: x', sets: [] }] };
    await db.workouts.put(w);
    await db.templates.put(t);
    const r = await relinkPackExercises();
    expect(r).toMatchObject({ workouts: 1, templates: 1, removed: 1, linked: 1 });
    const w2 = (await db.workouts.get('w1'))!;
    expect(w2.entries.map((e) => e.exerciseId)).toEqual(['lib:Dips_-_Chest_Version', LINKED]);
    expect(w2.entries[0].sets[0]).toMatchObject({ weightKg: 20, reps: 10 });
    const t2 = (await db.templates.get('t1'))!;
    expect(t2.items[0]).toMatchObject({ exerciseId: 'lib:Dips_-_Chest_Version', notes: 'As written in the program: Program Dips. Swap options: x' });
    expect(await db.customExercises.get(SWAPPED)).toMatchObject({ archived: true, aliasOf: 'lib:Dips_-_Chest_Version' });
    expect((await db.customExercises.get(LINKED))!.baseId).toBe('lib:Barbell_Hip_Thrust');
    // Running again changes nothing.
    expect(await relinkPackExercises()).toMatchObject({ workouts: 0, templates: 0, removed: 0, linked: 0 });
  });
});

describe('imports after the change', () => {
  it('sends a retired program name to the library exercise', async () => {
    const { matchExercise } = await import('../src/lib/importer');
    const lib: Exercise = { ...cx('lib:Dips_-_Chest_Version', 'Dips - Chest Version'), source: 'library' };
    const old: Exercise = { ...cx(SWAPPED, 'Program Dips'), archived: true, aliasOf: lib.id };
    expect(matchExercise('Program Dips', [old, lib])?.id).toBe(lib.id);
  });
});
