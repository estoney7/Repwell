// Data fixes that run on start and only touch data that still needs them.
// Ids only: the program's content stays in the encrypted pack.
import { db } from './db';
import { nowIso } from './ids';
import { takeSnapshot } from './backup';
import { importMergeTarget } from './importMerge';
import type { Template, TemplateItem } from './types';

/**
 * 2026-12-13: exercises of the locked program pack that are the same movement as a
 * library exercise now use the library one. Logged sets move with them, so autofill,
 * records and charts carry on. The program's own name is kept in the template notes.
 */
export const PACK1_SWAP: Record<string, string> = {
  '38fd18ca-5282-56b4-a51d-e1784880e97d': 'lib:Dips_-_Chest_Version',
  '81d69051-1977-5d1d-8a6d-313a947fff36': 'lib:Around_The_Worlds',
  'b997275a-3de5-53ee-af28-77e730e1b919': 'lib:Reverse_Machine_Flyes',
  'ac3b8f0d-a415-55fb-ae69-8362bf773e57': 'lib:Reverse_Grip_Bent-Over_Rows',
  '81d88e68-04e0-53bd-9f30-7b9280abe51c': 'lib:Dumbbell_Rear_Lunge',
  'ccbb4ad1-f132-55bf-8e28-ed6d6944ea34': 'lib:Leverage_Chest_Press',
  '480991f9-b360-5325-bf1a-6c73c4234164': 'lib:Incline_Dumbbell_Flyes',
  '872b4f6c-ef75-5b2d-95ca-2ff7f732bfb8': 'lib:Butterfly',
  '77c9fdd9-5ccf-5eac-985b-9048a33bc79d': 'lib:Incline_Dumbbell_Bench_With_Palms_Facing_In',
  'ab005e54-844a-50c9-bbe0-8e439c840b2c': 'lib:Bent_Over_Barbell_Row',
  '1f3e210b-1054-57b8-9fd9-8982f9cc29eb': 'lib:Front_Plate_Raise',
  '46c52ab7-85e8-5bb0-948c-907c1f104916': 'lib:Side_Lateral_Raise'
};

/** Program variations that stay custom but show the closest library exercise's photos and steps. */
export const PACK1_LINK: Record<string, string> = {
  'edf11906-1363-56fd-a686-50c41642e0a9': 'lib:Barbell_Squat',
  '45099ae5-0b2e-52b8-952e-f441457fb42d': 'lib:Split_Squat_with_Dumbbells',
  '48dc977f-94c7-5a78-9fda-59286470839b': 'lib:Barbell_Incline_Bench_Press_-_Medium_Grip',
  '7b2577a9-f43d-56f4-b555-433216c1fbec': 'lib:Pullups',
  '74f545f5-edf7-584b-9fcb-54c6c72a68b6': 'lib:Plie_Dumbbell_Squat',
  'a8d65616-8a7a-52cb-97d6-51e5f6848f7c': 'lib:Barbell_Hip_Thrust',
  'a53ab114-b0a2-5958-abd2-3be88550c14b': 'lib:Incline_Push-Up',
  'ce82afb2-9ce3-5772-9438-6b93c1a04823': 'lib:Straight-Arm_Pulldown',
  'a6d2fea0-db57-56f5-81dd-dc3eea9ffb11': 'lib:Dumbbell_Alternate_Bicep_Curl',
  'ea0197b3-1a9d-5dfd-a0b1-3453dcd57709': 'lib:Lying_Dumbbell_Tricep_Extension',
  '7a61eb33-cdab-501c-b8af-9cd53b4afbd9': 'lib:Tate_Press',
  '2335d5a5-2ec6-5bee-8c0c-155276b938fe': 'lib:Seated_Bent-Over_Two-Arm_Dumbbell_Triceps_Extension'
};

/** Moves workouts and templates from swapped custom exercises to their library match. */
export async function relinkPackExercises(): Promise<{ workouts: number; templates: number; removed: number; linked: number }> {
  const customs = await db.customExercises.toArray();
  const names = new Map(customs.filter((c) => PACK1_SWAP[c.id]).map((c) => [c.id, c.name]));
  const present = new Map(customs.filter((c) => PACK1_SWAP[c.id] && !c.aliasOf).map((c) => [c.id, c.name]));
  const stale = async () => (await db.workouts.toArray()).filter((w) => w.entries.some((e) => !!PACK1_SWAP[e.exerciseId])).length + (await db.templates.filter((t) => t.items.some((i) => !!PACK1_SWAP[i.exerciseId])).count());
  const toLink = customs.filter((c) => PACK1_LINK[c.id] && !c.baseId);
  const out = { workouts: 0, templates: 0, removed: 0, linked: 0 };
  if (!present.size && !toLink.length && !(await stale())) return out;
  await takeSnapshot('Before linking program exercises to the library');
  await db.transaction('rw', [db.workouts, db.templates, db.customExercises], async () => {
    {
      await db.workouts.toCollection().modify((w) => {
        let hit = false;
        for (const e of w.entries)
          if (PACK1_SWAP[e.exerciseId]) {
            e.exerciseId = PACK1_SWAP[e.exerciseId];
            hit = true;
          }
        if (hit) {
          w.updatedAt = nowIso();
          out.workouts++;
        }
      });
      await db.templates.toCollection().modify((t) => {
        let hit = false;
        for (const i of t.items) {
          const name = names.get(i.exerciseId);
          if (!PACK1_SWAP[i.exerciseId]) continue;
          const note = name ? `As written in the program: ${name}.` : '';
          if (note && !i.notes.includes(note)) i.notes = [note, i.notes].filter(Boolean).join(' ');
          i.exerciseId = PACK1_SWAP[i.exerciseId];
          hit = true;
        }
        if (hit) {
          t.updatedAt = nowIso();
          out.templates++;
        }
      });
      // Kept, hidden, so a later import of the program's name still lands on the library exercise.
      for (const id of present.keys()) await db.customExercises.update(id, { archived: true, aliasOf: PACK1_SWAP[id], updatedAt: nowIso() });
      out.removed = present.size;
    }
    for (const c of toLink) await db.customExercises.update(c.id, { baseId: PACK1_LINK[c.id], updatedAt: nowIso() });
    out.linked = toLink.length;
  });
  return out;
}

/**
 * Merges the one off customs from the Caliber import (IMPORT_MERGE_NAMES) into the exercise
 * they really are. Logged sets and template items move over; the custom is hidden with
 * aliasOf. Only touches customs with no baseId (program variations keep theirs), and a
 * program target only once the program is unlocked.
 */
export async function mergeImportedCustoms(): Promise<{ workouts: number; templates: number; merged: string[] }> {
  const { matchKey } = await import('./importer');
  const customs = await db.customExercises.toArray();
  const ids = new Set(customs.map((c) => c.id));
  const move = new Map<string, string>();
  const toHide: { id: string; target: string; name: string }[] = [];
  for (const c of customs) {
    if (c.baseId || PACK1_SWAP[c.id] || PACK1_LINK[c.id]) continue;
    const target = importMergeTarget(matchKey(c.name), matchKey);
    if (!target || target === c.id) continue;
    if (!target.startsWith('lib:') && !ids.has(target)) continue;
    if (c.aliasOf) {
      if (c.aliasOf === target) move.set(c.id, target);
      continue;
    }
    move.set(c.id, target);
    toHide.push({ id: c.id, target, name: c.name });
  }
  const out = { workouts: 0, templates: 0, merged: toHide.map((x) => x.name) };
  if (!move.size) return out;
  const stale = toHide.length || (await db.workouts.toArray()).some((w) => w.entries.some((e) => move.has(e.exerciseId))) || (await db.templates.filter((t) => t.items.some((i) => move.has(i.exerciseId))).count());
  if (!stale) return out;
  await takeSnapshot('Before merging imported one off exercises into the library');
  await db.transaction('rw', [db.workouts, db.templates, db.customExercises], async () => {
    await db.workouts.toCollection().modify((w) => {
      let hit = false;
      for (const e of w.entries) {
        const to = move.get(e.exerciseId);
        if (to) {
          e.exerciseId = to;
          hit = true;
        }
      }
      if (hit) {
        w.updatedAt = nowIso();
        out.workouts++;
      }
    });
    await db.templates.toCollection().modify((t) => {
      let hit = false;
      for (const i of t.items) {
        const to = move.get(i.exerciseId);
        if (to) {
          i.exerciseId = to;
          hit = true;
        }
      }
      if (hit) {
        t.updatedAt = nowIso();
        out.templates++;
      }
    });
    // Kept, hidden, so the next import of the same name lands on the merged exercise.
    for (const x of toHide) await db.customExercises.update(x.id, { archived: true, aliasOf: x.target, updatedAt: nowIso() });
  });
  return out;
}

/**
 * 2026-12-31: the program lists warm ups and working sets as two exercises, but the pack had
 * them as one, with one rest time and the working rep range over both. Template item to
 * split, and the id its warm ups get (the same one the pack now uses).
 */
export const PACK1_WARMUPS: Record<string, string> = {
  '1ff52036-1362-50ec-b4a1-cdf72e218ba5': '239348c4-c57f-5ddc-b38b-0a54a381fb78',
  '8cbce726-45a9-5bcb-ae11-75d78bb77495': '971356c4-145f-5425-981c-ec44b07d1339',
  '244347ab-db39-58cb-8a17-14452e36503e': '85d0bf51-f95f-5662-bb33-cd5a158f1dd2'
};
const COMBINED = /^warm ?up (\d+ x [\d-]+) \((rest [^)]+)\), then (\d+ x [\d-]+) working \((rest [^)]+)\)$/i;
const WARMUP_REST_SEC = 90;

/**
 * Splits a combined template item into its warm ups and its working sets, in place. Set
 * counts, weights, notes and the exercise stay as they are, including your own edits; one
 * whose target was reworded, or that is in a superset, is left alone. Logged workouts are
 * not touched (lastEntryFor reads both forms).
 */
export async function splitPackWarmups(): Promise<number> {
  const combined = (t: Template, i: TemplateItem) =>
    !!PACK1_WARMUPS[i.id] && !i.supersetId && COMBINED.test(i.target ?? '') && i.sets.some((s) => s.type === 'warmup') && i.sets.some((s) => s.type !== 'warmup') && !t.items.some((x) => x.id === PACK1_WARMUPS[i.id]);
  if (!(await db.templates.filter((t) => t.items.some((i) => combined(t, i))).count())) return 0;
  // Not in the middle of a workout: finishing it would ask about the exercise that was split.
  if (await db.workouts.filter((w) => w.endedAt == null).count()) return 0;
  await takeSnapshot('Before listing program warm ups on their own');
  let n = 0;
  await db.templates.toCollection().modify((t) => {
    const items = t.items.flatMap((i) => {
      if (!combined(t, i)) return [i];
      const [, warm, warmRest, work, workRest] = i.target!.match(COMBINED)!;
      n++;
      const { repRange: _, ...base } = i;
      return [
        { ...base, id: PACK1_WARMUPS[i.id], restSec: WARMUP_REST_SEC, target: `Warm up: ${warm}, ${warmRest}`, sets: i.sets.filter((s) => s.type === 'warmup') },
        { ...i, target: `Working sets: ${work}, ${workRest}`, sets: i.sets.filter((s) => s.type !== 'warmup') }
      ];
    });
    if (items.length === t.items.length) return;
    t.items = items;
    t.updatedAt = nowIso();
  });
  return n;
}

/**
 * Runs on every start. Each step only acts on data that still needs it, so a backup
 * restored from before a change gets fixed too.
 */
export async function runMigrations() {
  try {
    await relinkPackExercises();
  } catch (e) {
    console.error('Migration failed', e);
  }
  try {
    await mergeImportedCustoms();
  } catch (e) {
    console.error('Migration failed', e);
  }
  try {
    await splitPackWarmups();
  } catch (e) {
    console.error('Migration failed', e);
  }
}
