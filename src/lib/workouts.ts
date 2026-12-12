import { db, getSettings } from './db';
import { newId, nowIso } from './ids';
import type { LoggedSet, Template, TemplateItem, Workout, WorkoutEntry } from './types';
import { takeSnapshot } from './backup';

export function blankSet(prev?: Partial<LoggedSet>): LoggedSet {
  return {
    id: newId(),
    type: prev?.type === 'warmup' ? 'normal' : prev?.type ?? 'normal',
    weightKg: prev?.weightKg ?? null,
    reps: prev?.reps ?? null,
    rpe: null,
    done: false,
    completedAt: null
  };
}

export async function activeWorkout(): Promise<Workout | undefined> {
  const open = await db.workouts.filter((w) => w.endedAt == null).toArray();
  open.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return open[0];
}

export async function finishedWorkouts(): Promise<Workout[]> {
  const all = await db.workouts.orderBy('startedAt').reverse().toArray();
  return all.filter((w) => w.endedAt != null);
}

/** The most recent finished entry for an exercise, used to autofill new sets. */
export async function lastEntryFor(exerciseId: string, excludeWorkoutId?: string): Promise<{ workout: Workout; entry: WorkoutEntry } | null> {
  const all = await db.workouts.orderBy('startedAt').reverse().toArray();
  for (const w of all) {
    if (w.id === excludeWorkoutId || w.endedAt == null) continue;
    const entry = w.entries.find((e) => e.exerciseId === exerciseId && e.sets.some((s) => s.done));
    if (entry) return { workout: w, entry };
  }
  return null;
}

/** Build sets for an exercise: template targets first, otherwise last time's done sets. */
async function autofillSets(exerciseId: string, item?: TemplateItem): Promise<LoggedSet[]> {
  const last = await lastEntryFor(exerciseId);
  const lastDone = last?.entry.sets.filter((s) => s.done) ?? [];
  if (item && item.sets.length) {
    return item.sets.map((t, i) => {
      const prev = lastDone[i];
      return {
        ...blankSet(),
        type: t.type,
        reps: t.reps ?? prev?.reps ?? null,
        weightKg: t.weightKg ?? prev?.weightKg ?? null,
        rpe: null
      };
    });
  }
  if (lastDone.length) return lastDone.map((s) => ({ ...blankSet(), type: s.type, reps: s.reps, weightKg: s.weightKg }));
  return [blankSet(), blankSet(), blankSet()];
}

export async function startWorkout(template?: Template): Promise<Workout> {
  const settings = await getSettings();
  const entries: WorkoutEntry[] = [];
  // Superset ids are re-issued so a workout never shares group ids with its template.
  const groupMap = new Map<string, string>();
  for (const item of template?.items ?? []) {
    let supersetId: string | null = null;
    if (item.supersetId) {
      if (!groupMap.has(item.supersetId)) groupMap.set(item.supersetId, newId());
      supersetId = groupMap.get(item.supersetId)!;
    }
    entries.push({
      id: newId(),
      exerciseId: item.exerciseId,
      restSec: item.restSec || settings.defaultRestSec,
      supersetId,
      notes: item.notes,
      target: item.target,
      sets: await autofillSets(item.exerciseId, item)
    });
  }
  const w: Workout = {
    id: newId(),
    name: template?.name ?? defaultWorkoutName(),
    templateId: template?.id ?? null,
    gymId: settings.activeGymId,
    startedAt: nowIso(),
    endedAt: null,
    notes: '',
    entries,
    updatedAt: nowIso()
  };
  await db.workouts.put(w);
  return w;
}

export function defaultWorkoutName(d = new Date()): string {
  const h = d.getHours();
  const part = h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening';
  return `${part} workout`;
}

export async function makeEntry(exerciseId: string, restSec?: number): Promise<WorkoutEntry> {
  const settings = await getSettings();
  return {
    id: newId(),
    exerciseId,
    restSec: restSec ?? settings.defaultRestSec,
    supersetId: null,
    notes: '',
    sets: await autofillSets(exerciseId)
  };
}

export async function saveWorkout(w: Workout): Promise<Workout> {
  const next = { ...w, updatedAt: nowIso() };
  await db.workouts.put(next);
  return next;
}

export async function finishWorkout(w: Workout, dropIncomplete: boolean): Promise<Workout> {
  const entries = dropIncomplete
    ? w.entries.map((e) => ({ ...e, sets: e.sets.filter((s) => s.done) })).filter((e) => e.sets.length)
    : w.entries;
  const done = await saveWorkout({ ...w, entries, endedAt: nowIso() });
  await takeSnapshot(`After finishing "${w.name}"`);
  return done;
}

export async function discardWorkout(id: string) {
  await db.workouts.delete(id);
}

/** Turn a workout into a reusable template, keeping its exercise order, supersets and sets. */
export async function templateFromWorkout(w: Workout, name: string): Promise<Template> {
  const groupMap = new Map<string, string>();
  const t: Template = {
    id: newId(),
    name,
    notes: '',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    items: w.entries.map((e) => {
      let supersetId: string | null = null;
      if (e.supersetId) {
        if (!groupMap.has(e.supersetId)) groupMap.set(e.supersetId, newId());
        supersetId = groupMap.get(e.supersetId)!;
      }
      return {
        id: newId(),
        exerciseId: e.exerciseId,
        restSec: e.restSec,
        supersetId,
        notes: e.notes,
        target: e.target,
        sets: e.sets.map((s) => ({ reps: s.reps, weightKg: null, rpe: null, type: s.type }))
      };
    })
  };
  await db.templates.put(t);
  return t;
}

/**
 * Superset rest rule: rest after a set only when it is the last exercise in its
 * group for that round. Returns the rest in seconds, or 0 for "go straight to next".
 */
export function restAfterSet(w: Workout, entryId: string): number {
  const idx = w.entries.findIndex((e) => e.id === entryId);
  const e = w.entries[idx];
  if (!e) return 0;
  if (!e.supersetId) return e.restSec;
  const next = w.entries[idx + 1];
  if (next && next.supersetId === e.supersetId) return 0;
  return e.restSec;
}

/** Link an entry with the one below it into a superset, or unlink it. */
export function toggleSupersetWithNext(w: Workout | Template, index: number): void {
  const list: { supersetId: string | null }[] = 'entries' in w ? w.entries : w.items;
  const a = list[index];
  const b = list[index + 1];
  if (!a || !b) return;
  if (a.supersetId && a.supersetId === b.supersetId) {
    // Split the group between a and b.
    const newGroup = newId();
    for (let i = index + 1; i < list.length && list[i].supersetId === a.supersetId; i++) list[i].supersetId = newGroup;
    tidyGroups(list);
    return;
  }
  const id = a.supersetId ?? b.supersetId ?? newId();
  const old = b.supersetId;
  a.supersetId = id;
  for (let i = index + 1; i < list.length && (list[i] === b || (old && list[i].supersetId === old)); i++) list[i].supersetId = id;
  tidyGroups(list);
}

/** A group with a single member is not a superset. */
function tidyGroups(list: { supersetId: string | null }[]) {
  const counts = new Map<string, number>();
  for (const x of list) if (x.supersetId) counts.set(x.supersetId, (counts.get(x.supersetId) ?? 0) + 1);
  for (const x of list) if (x.supersetId && counts.get(x.supersetId)! < 2) x.supersetId = null;
}

/** Next template in a program: the one after the most recently finished, wrapping round. */
export function nextInProgram(templates: Template[], workouts: Workout[], program: string): Template | undefined {
  const list = templates.filter((t) => t.program === program && !t.archived).sort((a, b) => (a.programOrder ?? 0) - (b.programOrder ?? 0));
  if (!list.length) return undefined;
  const ids = new Set(list.map((t) => t.id));
  const last = [...workouts]
    .filter((w) => w.endedAt && w.templateId && ids.has(w.templateId))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (!last) return list[0];
  const i = list.findIndex((t) => t.id === last.templateId);
  return list[(i + 1) % list.length];
}
