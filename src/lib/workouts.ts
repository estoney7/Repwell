import { db, getSettings } from './db';
import { newId, nowIso } from './ids';
import type { LoggedSet, RepRangeValue, Template, TemplateItem, TemplateSet, Workout, WorkoutEntry } from './types';
import { takeSnapshot } from './backup';
import { fromDisplay } from './calc';
import { deloadOn, easeSets } from './progression';
import { comebackFor } from './comeback';
import { guessTimed, loggedAsTimed, secFromTarget } from './timed';
import { loadLibrary } from './library';

export function blankSet(prev?: Partial<LoggedSet>): LoggedSet {
  return {
    id: newId(),
    type: prev?.type === 'warmup' ? 'normal' : prev?.type ?? 'normal',
    weightKg: prev?.weightKg ?? null,
    reps: prev?.reps ?? null,
    ...(prev?.sec != null ? { sec: prev.sec } : {}),
    rpe: null,
    done: false,
    completedAt: null
  };
}

/*
 * Rescue copy (2.46): if the phone refuses to save the running workout, its newest version
 * is kept in localStorage, a separate store, until a save works again. It is picked up the
 * next time the app looks for a running workout, so closing the app in between loses nothing.
 */
const RESCUE_KEY = 'repwell.rescue';

export function keepRescueCopy(w: Workout) {
  try {
    localStorage.setItem(RESCUE_KEY, JSON.stringify({ ...w, updatedAt: nowIso() }));
  } catch {
    /* full or not available */
  }
}

export function dropRescueCopy() {
  try {
    localStorage.removeItem(RESCUE_KEY);
  } catch {
    /* not available */
  }
}

async function takeRescueCopy() {
  let r: Workout | null = null;
  try {
    r = JSON.parse(localStorage.getItem(RESCUE_KEY) ?? 'null');
  } catch {
    /* not available or not readable */
  }
  if (!r?.id || r.endedAt != null) return;
  const saved = await db.workouts.get(r.id);
  if (!saved || (saved.endedAt == null && saved.updatedAt < r.updatedAt)) await db.workouts.put(r);
  dropRescueCopy();
}

/**
 * Whether every workout is finished, from 2 counts. Only finished ones are in the endedAt
 * index, so equal counts mean none is open. Looking at each workout instead read the whole
 * history one row at a time, several times over, each time the app opened (3.3.3).
 */
async function noneOpen(): Promise<boolean> {
  const [all, ended] = await Promise.all([db.workouts.count(), db.workouts.orderBy('endedAt').count()]);
  return all === ended;
}

export async function activeWorkout(): Promise<Workout | undefined> {
  await takeRescueCopy();
  if (await noneOpen()) return undefined;
  const open = await db.workouts.filter((w) => w.endedAt == null).toArray();
  open.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return open[0];
}

/** The open workout, read only: newest first, so it is found at once. For live queries, which must not write. */
export const runningWorkout = async (): Promise<Workout | undefined> =>
  (await noneOpen()) ? undefined : db.workouts.orderBy('startedAt').reverse().filter((w) => w.endedAt == null).first();

/*
 * Finished workouts, newest first, kept in memory. Every exercise card asks for "last
 * time", and each set ticked saves the active workout, so reading the whole table each
 * time made the workout screen slow with a long history. The copy is dropped whenever a
 * finished workout is added, changed or removed; ticks on the active one leave it alone.
 */
let finishedCache: { rev: number; count: number; list: Workout[] } | null = null;
let rev = 0;
db.workouts.hook('creating', () => void rev++);
db.workouts.hook('deleting', () => void rev++);
db.workouts.hook('updating', (mods: object, _key, obj: Workout) => {
  if (obj.endedAt != null || 'endedAt' in mods) rev++;
});

export async function finishedWorkouts(): Promise<Workout[]> {
  const count = await db.workouts.count();
  if (finishedCache && finishedCache.rev === rev && finishedCache.count === count) return finishedCache.list;
  // Cards ask at the same moment on open: share one read between them.
  const key = `${rev}:${count}`;
  if (pending && pending.key === key) return pending.p;
  const r = rev;
  const p = db.workouts
    .orderBy('startedAt')
    .toArray()
    .then((all) => {
      // Turned around here: asking the database for newest first makes it hand over one row at a time.
      const list = all.reverse().filter((w) => w.endedAt != null);
      finishedCache = { rev: r, count, list };
      return list;
    })
    .finally(() => {
      if (pending?.p === p) pending = null;
    });
  pending = { key, p };
  return p;
}
let pending: { key: string; p: Promise<Workout[]> } | null = null;

/** What an exercise in a workout or template is there for: only warm ups, or working sets (with or without warm ups). */
export type SetRole = 'warmup' | 'work';
export const roleOf = (sets: { type: string }[]): SetRole => (sets.length > 0 && sets.every((s) => s.type === 'warmup') ? 'warmup' : 'work');

/** How many times the exercise at `index` comes earlier in the list in the same role (0 = first). */
export function occurrenceOf(list: { exerciseId: string; sets: { type: string }[] }[], index: number): number {
  const x = list[index];
  return list.slice(0, index).filter((y) => y.exerciseId === x.exerciseId && roleOf(y.sets) === roleOf(x.sets)).length;
}

/** Names compared loosely, so an imported "Day 3: Strength" counts as that program day. */
const sameName = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * The last time this exercise was done. With a template, only that template counts as
 * "last time": a workout started from it, or an imported workout with the same name.
 * If the exercise was only ever done in other workouts, the most recent of those is
 * returned with other set, so the screen can name where the numbers came from and
 * prefill and progression hints can leave them alone. When an exercise is in a day more
 * than once, `occurrence` says which copy (0 first, 1 second), so each lines up with itself.
 *
 * Sessions done light on purpose (a deload or the first one after a break) do not become
 * the new normal: the last full session is used instead, unless the light one ended up as
 * heavy, or there is nothing else to go by (2.46).
 *
 * otherDay marks numbers from a different day of the same program (3.0.1).
 *
 * Warm ups can be an exercise of their own, ahead of the working sets (3.3.2). `role` says
 * which of the two is asked for, and `occurrence` counts within it, so working sets never
 * line up with warm ups. Older workouts with both in one exercise answer for either.
 */
export async function lastEntryFor(
  exerciseId: string,
  excludeWorkoutId?: string,
  templateId?: string | null,
  occurrence = 0,
  role: SetRole = 'work'
): Promise<{ workout: Workout; entry: WorkoutEntry; other?: boolean; otherDay?: boolean } | null> {
  const all = await finishedWorkouts();
  const template = templateId ? await db.templates.get(templateId) : undefined;
  const tName = template?.name ?? null;
  const isSame = (w: Workout) => !!templateId && (w.templateId === templateId || (w.templateId == null && tName != null && sameName(w.name, tName)));
  let sameFallback: { workout: Workout; entry: WorkoutEntry } | null = null;
  let light: { workout: Workout; entry: WorkoutEntry } | null = null;
  const top = (e: WorkoutEntry) => Math.max(0, ...e.sets.filter((s) => s.done && (s.type === 'warmup') === (role === 'warmup')).map((s) => s.weightKg ?? 0));
  const orLight = (hit: { workout: Workout; entry: WorkoutEntry }) => (light && top(light.entry) >= top(hit.entry) ? light : hit);
  let other: { workout: Workout; entry: WorkoutEntry; other: true } | null = null;
  for (const w of all) {
    if (w.id === excludeWorkoutId || w.endedAt == null) continue;
    const done = w.entries.filter((e) => e.exerciseId === exerciseId && e.sets.some((s) => s.done && (s.type === 'warmup') === (role === 'warmup')));
    if (!done.length) continue;
    if (!templateId) {
      if (!w.eased) return orLight({ workout: w, entry: done[0] });
      light ??= { workout: w, entry: done[0] };
      continue;
    }
    if (isSame(w)) {
      // Same program day: line up by position among this exercise's entries.
      const pick = done[occurrence];
      if (pick && w.eased) {
        light ??= { workout: w, entry: pick };
        continue;
      }
      if (pick) return orLight({ workout: w, entry: pick });
      // Not done at that position that time: look further back for this template.
      sameFallback ??= { workout: w, entry: done[done.length - 1] };
      continue;
    }
    other ??= { workout: w, entry: done[0], other: true };
  }
  const own = light ?? sameFallback;
  if (own || !other) return own;
  const from = template?.program && other.workout.templateId ? await db.templates.get(other.workout.templateId) : undefined;
  return from && from.program === template?.program ? { ...other, otherDay: true } : other;
}

/**
 * Build sets for an exercise. Each set takes the weight and reps done in the same
 * position last time (same template first, see lastEntryFor), falling back to the
 * template's own numbers. Carried values are flagged so the screen can show them
 * as suggestions until they are changed or ticked off.
 *
 * Also settles whether the exercise is counted in seconds or reps (2.47): what the template
 * says, else how it was logged last time on this day, else a time in the target ("3 x 45 s")
 * or the kind of exercise (planks, holds, carries, cardio).
 */
async function autofill(exerciseId: string, item?: TemplateItem, templateId?: string | null, occurrence = 0): Promise<{ sets: LoggedSet[]; timed?: true }> {
  const last = await lastEntryFor(exerciseId, undefined, templateId, occurrence, roleOf(item?.sets ?? []));
  // Numbers from a different program day are not carried into this one.
  const lastDone = last && !last.other ? last.entry.sets.filter((s) => s.done) : [];
  const timed =
    item?.timed ??
    (last && (!item || !last.other) ? loggedAsTimed(last.entry) : undefined) ??
    (secFromTarget(item?.target) != null || guessTimed(await exerciseInfo(exerciseId)));
  const flag = timed ? { timed: true as const } : {};
  const amount = (prev?: Partial<LoggedSet>, plan?: { reps: number | null; sec?: number | null }) => {
    if (!timed) return { reps: prev?.reps ?? plan?.reps ?? null };
    const sec = prev?.sec ?? plan?.sec ?? secFromTarget(item?.target);
    return { reps: null, ...(sec != null ? { sec } : {}) };
  };
  if (item && item.sets.length) {
    const sets = item.sets.map((t, i) => {
      // Match by position among sets of the same type, so warm ups line up with warm ups.
      const sameType = lastDone.filter((s) => s.type === t.type);
      const pos = item.sets.slice(0, i).filter((x) => x.type === t.type).length;
      const prev = sameType[pos] ?? sameType[sameType.length - 1];
      return {
        ...blankSet(),
        type: t.type,
        ...amount(prev, t),
        weightKg: prev?.weightKg ?? t.weightKg ?? null,
        rpe: null,
        carried: !!prev && (prev.reps != null || prev.weightKg != null || prev.sec != null)
      };
    });
    return { sets, ...flag };
  }
  // An exercise added on the spot is not part of the day, so any last time will do.
  const anyDone = last?.entry.sets.filter((s) => s.done) ?? [];
  if (anyDone.length) return { sets: anyDone.map((s) => ({ ...blankSet(), type: s.type, ...amount(s), weightKg: s.weightKg, carried: true })), ...flag };
  return { sets: [blankSet(), blankSet(), blankSet()], ...flag };
}

/** An exercise's record, your own or the library's. */
async function exerciseInfo(id: string) {
  return (await db.customExercises.get(id)) ?? (await loadLibrary()).find((e) => e.id === id);
}

/** comeback: easing back in after a break. deload: a lighter week. Both lower carried weights. */
export type Ease = 'comeback' | 'deload';

/**
 * Starts a workout. Only one can run at a time: if one is already running it is returned
 * as it is. In a deload week every template starts lighter, wherever it is started from, and
 * so does each program day the first time it is done after a break (2.47, see comeback.ts).
 * Pass 'none' to use full weights anyway.
 */
export async function startWorkout(template?: Template, easeAsked?: Ease | 'none'): Promise<Workout> {
  const running = await activeWorkout();
  if (running) return running;
  const settings = await getSettings();
  const ease = easeAsked === 'none' ? undefined : easeAsked ?? (!template ? undefined : deloadOn(settings.deloadUntil) ? 'deload' : comebackFor(template, await finishedWorkouts()) ? 'comeback' : undefined);
  const stepKg = fromDisplay(settings.weightStep, settings.unit) ?? 0;
  const entries: WorkoutEntry[] = [];
  // Superset ids are re-issued so a workout never shares group ids with its template.
  const groupMap = new Map<string, string>();
  for (const [i, item] of (template?.items ?? []).entries()) {
    let supersetId: string | null = null;
    if (item.supersetId) {
      if (!groupMap.has(item.supersetId)) groupMap.set(item.supersetId, newId());
      supersetId = groupMap.get(item.supersetId)!;
    }
    const filled = await autofill(item.exerciseId, item, template?.id, occurrenceOf(template!.items, i));
    entries.push({
      id: newId(),
      exerciseId: item.exerciseId,
      restSec: item.restSec || settings.defaultRestSec,
      supersetId,
      notes: item.notes,
      target: item.target,
      ...(item.repRange ? { repRange: item.repRange } : {}),
      ...(filled.timed ? { timed: true } : {}),
      sets: ease ? easeSets(filled.sets, stepKg, ease === 'deload') : filled.sets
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
    ...(ease ? { eased: ease } : {}),
    updatedAt: nowIso()
  };
  await db.workouts.put(w);
  return w;
}

/**
 * Puts a workout that started lighter after a break back to full weights: every set still
 * to do whose number has not been touched takes the full weight from last time.
 */
export async function withFullWeights(w: Workout): Promise<Workout> {
  const template = w.templateId ? await db.templates.get(w.templateId) : undefined;
  const next = structuredClone(w);
  delete next.eased;
  const seen = new Map<string, number>();
  for (const e of next.entries) {
    const occ = seen.get(e.exerciseId) ?? 0;
    seen.set(e.exerciseId, occ + 1);
    const item = template?.items.filter((i) => i.exerciseId === e.exerciseId)[occ];
    if (!item) continue;
    const full = (await autofill(e.exerciseId, item, w.templateId, occurrenceOf(template!.items, template!.items.indexOf(item)))).sets;
    e.sets.forEach((s, i) => {
      const same = full.filter((x) => x.type === s.type)[e.sets.slice(0, i).filter((x) => x.type === s.type).length];
      if (!s.done && s.carried && same) s.weightKg = same.weightKg;
    });
  }
  return next;
}

export function defaultWorkoutName(d = new Date()): string {
  const h = d.getHours();
  const part = h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening';
  return `${part} workout`;
}

/**
 * Swap an exercise for another mid workout (machine busy). Sets already ticked off stay
 * with the old exercise, so nothing logged is lost; the sets still to do move to the new
 * one, same count and types, with weight and reps from the last time it was done
 * (blank weight and the planned reps if never). Rest, superset, target and rep range carry over.
 * Returns the entries that take the old entry's place.
 */
export async function swapEntry(old: WorkoutEntry, exerciseId: string): Promise<WorkoutEntry[]> {
  const done = old.sets.filter((s) => s.done);
  const todo = old.sets.filter((s) => !s.done);
  const plan = todo.length ? todo : [blankSet(old.sets[old.sets.length - 1])];
  const last = await lastEntryFor(exerciseId, undefined, null, 0, roleOf(plan));
  const lastDone = last?.entry.sets.filter((s) => s.done) ?? [];
  const timed = loggedAsTimed(last?.entry) ?? guessTimed(await exerciseInfo(exerciseId));
  const sets: LoggedSet[] = plan.map((t, i) => {
    const sameType = lastDone.filter((s) => s.type === t.type);
    const pos = plan.slice(0, i).filter((x) => x.type === t.type).length;
    const prev = sameType[pos] ?? sameType[sameType.length - 1];
    const amount = timed ? { reps: null, ...((prev?.sec ?? t.sec) != null ? { sec: prev?.sec ?? t.sec } : {}) } : { reps: prev?.reps ?? t.reps ?? null };
    return { ...blankSet(), type: t.type, weightKg: prev?.weightKg ?? null, ...amount, carried: !!prev };
  });
  const fresh: WorkoutEntry = {
    id: newId(),
    exerciseId,
    restSec: old.restSec,
    supersetId: old.supersetId,
    notes: '',
    // A superset label at the start of the target ("A1: ...") belongs to the old position.
    target: done.length && old.target ? old.target.replace(/^[A-Z]\d+:\s*/, '') || undefined : old.target,
    ...(old.repRange ? { repRange: old.repRange } : {}),
    ...(timed ? { timed: true } : {}),
    sets
  };
  return done.length ? [{ ...old, sets: done }, fresh] : [fresh];
}

/**
 * Saves a rep range on the template a workout came from, for the same exercise at the
 * same position (its first, second... appearance), so next time starts with it.
 */
export async function setTemplateRepRange(templateId: string, exerciseId: string, occurrence: number, range: RepRangeValue | null): Promise<boolean> {
  const t = await db.templates.get(templateId);
  if (!t) return false;
  const item = t.items.filter((i) => i.exerciseId === exerciseId)[occurrence];
  if (!item) return false;
  item.repRange = range;
  await db.templates.put({ ...t, updatedAt: nowIso() });
  return true;
}

/** Saves the reps or time choice on the template, when the template has a choice of its own. */
export async function setTemplateTimed(templateId: string, exerciseId: string, occurrence: number, timed: boolean): Promise<void> {
  const t = await db.templates.get(templateId);
  const item = t?.items.filter((i) => i.exerciseId === exerciseId)[occurrence];
  if (!t || !item || item.timed == null || item.timed === timed) return;
  item.timed = timed;
  await db.templates.put({ ...t, updatedAt: nowIso() });
}

export async function makeEntry(exerciseId: string, restSec?: number): Promise<WorkoutEntry> {
  const settings = await getSettings();
  return {
    id: newId(),
    exerciseId,
    restSec: restSec ?? settings.defaultRestSec,
    supersetId: null,
    notes: '',
    ...(await autofill(exerciseId))
  };
}

export async function saveWorkout(w: Workout): Promise<Workout> {
  const next = { ...w, updatedAt: nowIso() };
  await db.workouts.put(next);
  return next;
}

/** Saves the workout as finished, now or at `endedAt` (a workout left open is ended at its last set). */
export async function finishWorkout(w: Workout, dropIncomplete: boolean, endedAt = nowIso()): Promise<Workout> {
  const entries = dropIncomplete
    ? w.entries.map((e) => ({ ...e, sets: e.sets.filter((s) => s.done) })).filter((e) => e.sets.length)
    : w.entries;
  const done = await saveWorkout({ ...w, entries, endedAt: endedAt < w.startedAt ? w.startedAt : endedAt });
  dropRescueCopy();
  // The workout is saved at this point. A restore point that cannot be made (storage full)
  // must not hold up finishing.
  await takeSnapshot(`After finishing "${w.name}"`).catch(() => {});
  return done;
}

export async function discardWorkout(id: string) {
  await db.workouts.delete(id);
  dropRescueCopy();
}

const templateSet = (s: LoggedSet): TemplateSet => ({ reps: s.reps, ...(s.sec != null ? { sec: s.sec } : {}), weightKg: null, rpe: null, type: s.type });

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
        ...(e.repRange ? { repRange: e.repRange } : {}),
        ...(e.timed != null ? { timed: e.timed } : {}),
        sets: e.sets.map(templateSet)
      };
    })
  };
  await db.templates.put(t);
  return t;
}

export interface TemplateDiff {
  added: string[];
  removed: string[];
  reordered: boolean;
}

/**
 * How a finished workout's exercise list differs from its template: exercises added,
 * removed (a replaced exercise counts as one of each) and whether the order changed.
 * Sets are not compared, because unticked sets are dropped on finishing.
 */
export function diffFromTemplate(t: Template, w: Workout): TemplateDiff | null {
  const tIds = t.items.map((i) => i.exerciseId);
  const wIds = w.entries.map((e) => e.exerciseId);
  const left = [...tIds];
  const added: string[] = [];
  for (const id of wIds) {
    const k = left.indexOf(id);
    if (k >= 0) left.splice(k, 1);
    else added.push(id);
  }
  const removed = left;
  const kept = wIds.filter((id) => tIds.includes(id));
  const keptInTemplate = tIds.filter((id) => wIds.includes(id));
  const reordered = kept.join('|') !== keptInTemplate.join('|');
  if (!added.length && !removed.length && !reordered) return null;
  return { added, removed, reordered };
}

/**
 * Rewrites a template's exercise list to match a workout. Exercises the template
 * already had keep their sets, targets, notes and rest; new ones take the workout's
 * sets (reps and set types, no weights). Name, notes, program and order are kept.
 * Supersets follow the workout.
 */
export async function updateTemplateFromWorkout(t: Template, w: Workout): Promise<Template> {
  const pool = [...t.items];
  const groupMap = new Map<string, string>();
  const items: TemplateItem[] = w.entries.map((e) => {
    let supersetId: string | null = null;
    if (e.supersetId) {
      if (!groupMap.has(e.supersetId)) groupMap.set(e.supersetId, newId());
      supersetId = groupMap.get(e.supersetId)!;
    }
    const k = pool.findIndex((i) => i.exerciseId === e.exerciseId);
    if (k >= 0) {
      const old = pool.splice(k, 1)[0];
      return { ...old, supersetId };
    }
    return {
      id: newId(),
      exerciseId: e.exerciseId,
      restSec: e.restSec,
      supersetId,
      notes: e.notes,
      target: e.target,
      ...(e.repRange ? { repRange: e.repRange } : {}),
      ...(e.timed != null ? { timed: e.timed } : {}),
      sets: e.sets.map(templateSet)
    };
  });
  const next: Template = { ...t, items, updatedAt: nowIso() };
  await db.templates.put(next);
  return next;
}

/**
 * Superset rest rule: rest after a set only when it is the last exercise in its
 * group for that round. Returns the rest in seconds, or 0 for "go straight to next".
 * Exercises further down the group with no sets left are passed over, so a group with
 * uneven sets still rests. With `setId` (the set being ticked), there is no rest after
 * the very last set of the workout.
 */
export function restAfterSet(w: Workout, entryId: string, setId?: string): number {
  const idx = w.entries.findIndex((e) => e.id === entryId);
  const e = w.entries[idx];
  if (!e) return 0;
  if (setId && !w.entries.some((x) => x.sets.some((s) => !s.done && s.id !== setId))) return 0;
  if (!e.supersetId) return e.restSec;
  for (let i = idx + 1; i < w.entries.length && w.entries[i].supersetId === e.supersetId; i++) {
    if (!w.entries[i].sets.length || w.entries[i].sets.some((s) => !s.done)) return 0;
  }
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

/**
 * The program days still to come, in order. Days are done once per round: a day done
 * early (out of order) is skipped when its turn comes, and the next suggestion is the
 * first day not yet done this round. A new round starts once every day has been done,
 * or when a day already done this round is done again.
 * Returns this round's remaining days followed by one full round.
 */
export function programQueue(templates: Template[], workouts: Workout[], program: string): Template[] {
  const r = programRound(templates, workouts, program);
  if (!r) return [];
  return [...r.days.filter((d) => !d.done).map((d) => d.template), ...r.days.map((d) => d.template)];
}

export interface ProgramRound {
  /** 1 for the first round ever done, counting up. */
  number: number;
  days: { template: Template; done: Workout | null }[];
  /** The day suggested next: the first not done this round. */
  next: Template;
}

/**
 * Where a program stands this round: each day in order, with the workout that ticked
 * it off this round if there is one. The rule matches programQueue: a round ends once
 * every day is done, or when a day already done this round is done again.
 */
export function programRound(templates: Template[], workouts: Workout[], program: string): ProgramRound | null {
  const list = templates.filter((t) => t.program === program && !t.archived).sort((a, b) => (a.programOrder ?? 0) - (b.programOrder ?? 0));
  if (!list.length) return null;
  const ids = new Set(list.map((t) => t.id));
  const done = [...workouts]
    .filter((w) => w.endedAt && w.templateId && ids.has(w.templateId))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  let round = new Map<string, Workout>();
  let number = 1;
  for (const w of done) {
    // Doing a day already done this round starts a new round with it, so days
    // skipped on purpose (or missing from imported history) are not held over.
    if (round.has(w.templateId!)) {
      round = new Map();
      number++;
    }
    round.set(w.templateId!, w);
    if (round.size === list.length) {
      round = new Map();
      number++;
    }
  }
  const days = list.map((t) => ({ template: t, done: round.get(t.id) ?? null }));
  return { number, days, next: days.find((d) => !d.done)!.template };
}

/** Next template in a program: the first day not yet done this round (see programQueue). */
export function nextInProgram(templates: Template[], workouts: Workout[], program: string): Template | undefined {
  return programQueue(templates, workouts, program)[0];
}

/**
 * Rounds of a superset an exercise has behind it. Warm ups and drop sets are not rounds: an
 * exercise stays up (-1) while its next set is one of those, unless it was skipped.
 */
function roundOf(e: WorkoutEntry): number {
  const extra = (s: LoggedSet) => s.type === 'warmup' || s.type === 'drop';
  const at = e.sets.findIndex((s) => !s.done);
  const due = e.sets[at];
  if (due?.type === 'warmup' && !e.sets.slice(at + 1).some((s) => s.done)) return -1;
  if (due?.type === 'drop' && at > 0 && !e.sets.slice(at + 1).some((s) => s.done)) return -1;
  return e.sets.filter((s) => s.done && !extra(s)).length;
}

/**
 * Where to go after ticking a set of a superset: the exercise whose turn it is, or null when
 * it is still the same one, the superset is finished, or the exercise is not in a superset.
 */
export function supersetJump(w: Workout, tickedEntryId: string): { entryId: string; setId: string } | null {
  const from = w.entries.find((e) => e.id === tickedEntryId);
  const pos = from?.supersetId ? nextSetPosition(w) : null;
  const to = pos && w.entries[pos.entryIndex];
  if (!to || to.id === tickedEntryId || to.supersetId !== from!.supersetId) return null;
  return { entryId: to.id, setId: to.sets[pos.setIndex].id };
}

/**
 * The set to do next: the first one not ticked, taking turns inside a superset. It carries
 * on from the exercise ticked last (2.48), so jumping ahead when a machine is busy does not
 * send you back to the skipped one until the ones after it are done.
 */
export function nextSetPosition(w: Workout): { entryIndex: number; setIndex: number } | null {
  const open = (e: WorkoutEntry) => e.sets.some((s) => !s.done);
  let at = 0;
  let latest = '';
  w.entries.forEach((e, i) => {
    for (const s of e.sets) if (s.done && s.completedAt && s.completedAt > latest) [latest, at] = [s.completedAt, i];
  });
  // Start of the superset the last ticked set belongs to, since it goes round.
  const ss = w.entries[at]?.supersetId;
  while (ss && w.entries[at - 1]?.supersetId === ss) at--;
  const order = [...w.entries.keys()].map((_, k, all) => (at + k) % all.length);
  const i = order.find((k) => open(w.entries[k]));
  if (i == null) return null;
  const e = w.entries[i];
  let pick = i;
  if (e.supersetId) {
    let best = Infinity;
    w.entries.forEach((g, j) => {
      if (g.supersetId !== e.supersetId || !open(g)) return;
      const round = roundOf(g);
      if (round < best) [best, pick] = [round, j];
    });
  }
  return { entryIndex: pick, setIndex: w.entries[pick].sets.findIndex((s) => !s.done) };
}

/** One step of a workout: an exercise on its own, or the exercises of one superset. */
export interface Block {
  /** The id of its first exercise. */
  id: string;
  entries: WorkoutEntry[];
}

export function blocksOf(entries: WorkoutEntry[]): Block[] {
  const out: Block[] = [];
  entries.forEach((e, i) => {
    if (e.supersetId && entries[i - 1]?.supersetId === e.supersetId) out[out.length - 1].entries.push(e);
    else out.push({ id: e.id, entries: [e] });
  });
  return out;
}

/**
 * Finished blocks in the order they were finished. The last one is still fresh; the ones
 * before it have been left behind and shrink to one line (3.5). Goes by when the sets were
 * ticked, so exercises done out of order work too.
 */
export function finishedBlocks(entries: WorkoutEntry[]): string[] {
  const at = (b: Block) => b.entries.flatMap((e) => e.sets).reduce((m, s) => (s.completedAt && s.completedAt > m ? s.completedAt : m), '');
  return blocksOf(entries)
    .filter((b) => b.entries.every((e) => e.sets.length > 0 && e.sets.every((s) => s.done)))
    .map((b) => ({ id: b.id, at: at(b) }))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map((b) => b.id);
}

/**
 * Letters for superset groups in list order: the first group is A, the next B, and so
 * on, with each member numbered (A1, A2). Exercises not in a superset get null.
 */
export function supersetTags(list: { supersetId: string | null }[]): (string | null)[] {
  const letters = new Map<string, string>();
  const seen = new Map<string, number>();
  return list.map((x, i) => {
    const g = x.supersetId;
    const grouped = !!g && (list[i - 1]?.supersetId === g || list[i + 1]?.supersetId === g);
    if (!g || !grouped) return null;
    if (!letters.has(g)) letters.set(g, String.fromCharCode(65 + (letters.size % 26)));
    const n = (seen.get(g) ?? 0) + 1;
    seen.set(g, n);
    return `${letters.get(g)}${n}`;
  });
}

/**
 * Move one exercise and update its superset to match where it was dropped. Dropped
 * between two exercises of the same superset, it joins that superset. Dropped next to
 * its own superset, it stays in it. Anywhere else it leaves its superset. Supersets
 * left with one exercise are dissolved.
 */
export function moveWithSupersets<T extends { supersetId: string | null }>(arr: T[], from: number, to: number): T[] {
  const next = arr.map((x) => ({ ...x }));
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  const above = next[to - 1];
  const below = next[to + 1];
  if (above?.supersetId && above.supersetId === below?.supersetId) item.supersetId = above.supersetId;
  else if (!(item.supersetId && (above?.supersetId === item.supersetId || below?.supersetId === item.supersetId))) item.supersetId = null;
  tidyGroups(next);
  return next;
}
