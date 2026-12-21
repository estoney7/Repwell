import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/lib/db';
import { mergeImportedCustoms, runMigrations } from '../src/lib/migrations';
import { IMPORT_MERGE_NAMES } from '../src/lib/importMerge';
import { matchExercise } from '../src/lib/importer';
import lib from '../src/data/exercises.json';
import type { Exercise, Template, Workout } from '../src/lib/types';

const LANDMINE = '021c7465-5abe-563e-a740-d74f2303921a';
const cx = (id: string, name: string, extra: Partial<Exercise> = {}): Exercise => ({ id, name, category: 'strength', equipment: 'other', primaryMuscles: [], secondaryMuscles: [], instructions: [], images: [], source: 'custom', ...extra });
const set = (w: number, r: number) => ({ id: `s${w}${r}`, type: 'normal' as const, weightKg: w, reps: r, rpe: null, done: true, completedAt: null });
const workout = (id: string, exerciseIds: string[]): Workout => ({
  id, name: 'Day', templateId: null, startedAt: '2026-10-01T10:00:00Z', endedAt: '2026-10-01T11:00:00Z', notes: '', updatedAt: '',
  entries: exerciseIds.map((x, i) => ({ id: `${id}e${i}`, exerciseId: x, restSec: 60, supersetId: null, notes: '', sets: [set(10 + i, 8)] }))
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('one off import customs', () => {
  it('every target is a real library exercise or a program exercise', () => {
    const ids = new Set((lib as { id: string }[]).map((e) => e.id));
    for (const [, id] of IMPORT_MERGE_NAMES) expect(id.startsWith('lib:') ? ids.has(id) : id.length === 36).toBe(true);
  });

  it('moves logged sets to the library exercise and hides the custom', async () => {
    await db.customExercises.bulkPut([cx('c1', 'Dumbbell Lateral Raise'), cx('c2', 'Dumbbell lateral raise hypertrophy'), cx('mine', 'My Own Thing'), cx('var', 'Dumbbell Fly', { baseId: 'lib:Dumbbell_Flyes' })]);
    await db.workouts.bulkPut([workout('w1', ['c1', 'mine']), workout('w2', ['c2', 'var'])]);
    const t: Template = { id: 't1', name: 'Day', notes: '', createdAt: '', updatedAt: '', items: [{ id: 'i1', exerciseId: 'c2', restSec: 60, supersetId: null, notes: '', sets: [] }] };
    await db.templates.put(t);
    const r = await mergeImportedCustoms();
    expect(r).toMatchObject({ workouts: 2, templates: 1 });
    expect(r.merged.sort()).toEqual(['Dumbbell Lateral Raise', 'Dumbbell lateral raise hypertrophy']);
    const w1 = (await db.workouts.get('w1'))!;
    expect(w1.entries.map((e) => e.exerciseId)).toEqual(['lib:Side_Lateral_Raise', 'mine']);
    expect(w1.entries[0].sets[0]).toMatchObject({ weightKg: 10, reps: 8 });
    expect((await db.workouts.get('w2'))!.entries.map((e) => e.exerciseId)).toEqual(['lib:Side_Lateral_Raise', 'var']);
    expect((await db.templates.get('t1'))!.items[0].exerciseId).toBe('lib:Side_Lateral_Raise');
    expect(await db.customExercises.get('c1')).toMatchObject({ archived: true, aliasOf: 'lib:Side_Lateral_Raise' });
    expect((await db.customExercises.get('mine'))!.archived).toBeFalsy();
    expect((await db.customExercises.get('var'))!.archived).toBeFalsy();
    expect(await mergeImportedCustoms()).toMatchObject({ workouts: 0, templates: 0, merged: [] });
  });

  it('waits for the program before merging into a program exercise', async () => {
    await db.customExercises.put(cx('c1', 'Single Arm Landmine Press'));
    await db.workouts.put(workout('w1', ['c1']));
    expect((await mergeImportedCustoms()).merged).toEqual([]);
    await db.customExercises.put(cx(LANDMINE, 'Landmine Press', { equipment: 'barbell' }));
    expect((await mergeImportedCustoms()).merged).toEqual(['Single Arm Landmine Press']);
    expect((await db.workouts.get('w1'))!.entries[0].exerciseId).toBe(LANDMINE);
  });

  it('fixes sets that point at an already hidden custom (old backup restored)', async () => {
    await db.customExercises.put(cx('c1', 'Machine Pec Deck Fly', { archived: true, aliasOf: 'lib:Butterfly' }));
    await db.workouts.put(workout('w1', ['c1']));
    await runMigrations();
    expect((await db.workouts.get('w1'))!.entries[0].exerciseId).toBe('lib:Butterfly');
  });

  it('a later import of the same names matches the library, with or without the old custom', () => {
    const all = (lib as Omit<Exercise, 'source'>[]).map((e) => ({ ...e, source: 'library' as const }));
    expect(matchExercise('Dumbbell Standing Rear Lateral Raise', all)?.id).toBe('lib:Seated_Bent-Over_Rear_Delt_Raise');
    expect(matchExercise('Sled 45° Leg Press', all)?.id).toBe('lib:Leg_Press');
    expect(matchExercise('Underhand pull ups', all)?.id).toBe('lib:Chin-Up');
  });
});
