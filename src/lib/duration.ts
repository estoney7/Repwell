import type { Template, Workout } from './types';

/**
 * Workout length (2.35). Every workout already stores when it started and when it
 * was finished; this turns that into an estimate of how long a day will take, so
 * the finish time can show before Start.
 *
 * The estimate is per set, not per workout, so it still works when a template has
 * gained or lost sets since last time, or when a past session was cut short:
 *   1. history (2.45): the average length of this day's last 6 sessions, start to
 *      finish. Needs 1 past session. (2.35 to 2.43 used pace per set x sets instead.)
 *   2. pace: the same, from your last 20 workouts of any kind. Needs 3.
 *   3. plan: 40 s per set plus the rest times in the template, plus 1 min to set up
 *      each exercise. Used before there is any history.
 * Sessions under 8 min or over 4 h, or with fewer than 3 ticked sets, are ignored
 * (imports without times, or a workout left open overnight).
 */
export type EstimateBasis = 'history' | 'pace' | 'plan';

export interface Estimate {
  ms: number;
  basis: EstimateBasis;
  /** How many past sessions the estimate is based on (0 for plan). */
  n: number;
}

const MIN = 60_000;
export const WORK_SEC = 40;
export const SETUP_SEC = 60;
const PLAUSIBLE_MIN = 8 * MIN;
const PLAUSIBLE_MAX = 4 * 60 * MIN;

/**
 * True length of a finished workout, or null when it is not known. History imported from
 * an app that gives dates but no times (Caliber) used to be filed as exactly 60 min; those
 * are treated as unknown, so a made up hour never reaches the averages (2.46).
 */
export function knownMs(w: Workout): number | null {
  if (!w.endedAt) return null;
  const ms = new Date(w.endedAt).getTime() - new Date(w.startedAt).getTime();
  if (!(ms > 0)) return null;
  const sets = w.entries.flatMap((e) => e.sets);
  const imported = w.templateId == null && sets.length > 0 && sets.every((s) => !s.completedAt);
  return imported && ms === 60 * MIN ? null : ms;
}

export const workoutMs = (w: Workout) => knownMs(w) ?? 0;

/** Average length of the workouts whose length is known and believable (8 min to 4 h), or null. */
export function averageMs(ws: Workout[]): number | null {
  const ms = ws.map(workoutMs).filter((x) => x >= PLAUSIBLE_MIN && x <= PLAUSIBLE_MAX);
  return ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : null;
}

const doneSets = (w: Workout) => w.entries.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);

export const templateSetCount = (t: Template) => t.items.reduce((n, i) => n + i.sets.length, 0);

/** Time per ticked set in a finished workout, or null if it is not a usable sample. */
export function msPerSet(w: Workout): number | null {
  const ms = workoutMs(w);
  const sets = doneSets(w);
  if (ms < PLAUSIBLE_MIN || ms > PLAUSIBLE_MAX || sets < 3) return null;
  return ms / sets;
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Plan based length from the template's sets and rest times. Supersets rest once per round. */
export function planMs(t: Template): number {
  let sec = 0;
  const items = t.items;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const sets = it.sets.length;
    if (!sets) continue;
    sec += SETUP_SEC + sets * WORK_SEC;
    const next = items[i + 1];
    const midSuperset = !!it.supersetId && next?.supersetId === it.supersetId;
    if (!midSuperset) {
      // Rest after every set of this exercise (or round of the superset) except the very last of the workout.
      const isLast = items.slice(i + 1).every((x) => !x.sets.length);
      sec += it.restSec * (isLast ? sets - 1 : sets);
    }
  }
  return sec * 1000;
}

/** Pace in ms per set from this template, else from all workouts. Null if there is no usable history. */
export function paceFor(templateId: string | null, finished: Workout[]): { pace: number; basis: 'history' | 'pace'; n: number } | null {
  if (templateId) {
    const mine = finished.filter((w) => w.templateId === templateId).map(msPerSet).filter((x): x is number => x != null).slice(0, 6);
    if (mine.length >= 1) return { pace: median(mine), basis: 'history', n: mine.length };
  }
  const any = finished.map(msPerSet).filter((x): x is number => x != null).slice(0, 20);
  if (any.length >= 3) return { pace: median(any), basis: 'pace', n: any.length };
  return null;
}

/** Lengths of the newest `per` sessions of one template that are 8 min to 4 h long. */
export function dayLengths(templateId: string, finished: Workout[], per = 6): number[] {
  const out: number[] = [];
  for (const w of finished) {
    if (w.templateId !== templateId) continue;
    const ms = workoutMs(w);
    if (ms >= PLAUSIBLE_MIN && ms <= PLAUSIBLE_MAX) out.push(ms);
    if (out.length >= per) break;
  }
  return out;
}

/** How long this template will take. `finished` is newest first, as finishedWorkouts() gives it. */
export function estimateTemplate(t: Template, finished: Workout[]): Estimate | null {
  const sets = templateSetCount(t);
  if (!sets) return null;
  // 2.45: once a day has been done, its estimate is simply how long it has taken you,
  // the average of its last 6 real sessions, so it matches Progress > Time per workout.
  const own = dayLengths(t.id, finished);
  if (own.length) return { ms: own.reduce((a, b) => a + b, 0) / own.length, basis: 'history', n: own.length };
  const p = paceFor(null, finished);
  if (p) return { ms: p.pace * sets, basis: p.basis, n: p.n };
  return { ms: planMs(t), basis: 'plan', n: 0 };
}

/**
 * Time left in a running workout: sets not yet ticked, at today's pace once 3 sets
 * are done, otherwise at the usual pace. Null when nothing is left to do.
 */
export function estimateRemaining(w: Workout, finished: Workout[], now = Date.now()): number | null {
  const left = w.entries.reduce((n, e) => n + e.sets.filter((s) => !s.done).length, 0);
  if (!left) return null;
  const done = doneSets(w);
  const elapsed = now - new Date(w.startedAt).getTime();
  let pace: number;
  if (done >= 3 && elapsed > 0) pace = elapsed / done;
  else {
    const p = paceFor(w.templateId, finished);
    if (p) pace = p.pace;
    else {
      const rests = w.entries.flatMap((e) => e.sets.map(() => e.restSec));
      pace = (WORK_SEC + (rests.length ? median(rests) : 90)) * 1000;
    }
  }
  return left * pace;
}

/** Rounds to 5 min above 30 min, so the estimate does not look more exact than it is. */
export function roundEstimate(ms: number): number {
  const min = ms / MIN;
  return (min > 30 ? Math.round(min / 5) * 5 : Math.max(5, Math.round(min))) * MIN;
}

export function fmtLength(ms: number): string {
  const min = Math.round(ms / MIN);
  const h = Math.floor(min / 60);
  const m = min % 60;
  // Non-breaking spaces so "1 h 55 min" never wraps across lines.
  return (min < 60 ? `${min} min` : m ? `${h} h ${m} min` : `${h} h`).replace(/ /g, '\u00a0');
}

export const fmtClock = (t: number) => new Date(t).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0');

export function basisText(e: Estimate): string {
  if (e.basis === 'history') return e.n === 1 ? 'how long it took last time' : `your average, last ${e.n} times`;
  if (e.basis === 'pace') return 'from your usual pace';
  return 'from the rest times';
}

/* ---------- Time per workout (2.45) ---------- */

export interface WorkoutTime {
  /** Template id, or "name:<name>" for workouts not started from a template (imports, empty workouts). */
  key: string;
  name: string;
  /** Mean length of the counted sessions. */
  avgMs: number;
  shortestMs: number;
  longestMs: number;
  lastMs: number;
  lastAt: string;
  /** Sessions counted (at most `per`). */
  n: number;
  /** Program position, for ordering; undefined for templates outside a program. */
  order?: number;
}

/**
 * Average length of each workout day, from finished workouts (newest first).
 * Groups by template, else by workout name. Uses the newest `per` sessions of each
 * that are 8 min to 4 h long (the same rule the estimate uses, so imports without
 * times and workouts left open overnight do not skew it). A workout is listed only
 * if it was done in the last `withinDays` days. Program days come first in program
 * order, then the rest by most recently done.
 */
export function timeByWorkout(finished: Workout[], templates: Template[], per = 6, withinDays = 180, now = Date.now()): WorkoutTime[] {
  const tById = new Map(templates.map((t) => [t.id, t]));
  const groups = new Map<string, { name: string; order?: number; ms: number[]; lastAt: string }>();
  const since = now - withinDays * 86400000;
  for (const w of finished) {
    if (new Date(w.startedAt).getTime() < since) continue;
    const ms = workoutMs(w);
    if (ms < PLAUSIBLE_MIN || ms > PLAUSIBLE_MAX) continue;
    const t = w.templateId ? tById.get(w.templateId) : undefined;
    const key = t ? t.id : `name:${(w.name || 'Workout').trim().toLowerCase()}`;
    let g = groups.get(key);
    if (!g) {
      g = { name: t?.name ?? (w.name || 'Workout'), order: t?.program ? t.programOrder : undefined, ms: [], lastAt: w.startedAt };
      groups.set(key, g);
    }
    if (g.ms.length < per) g.ms.push(ms);
  }
  const out: WorkoutTime[] = [...groups].map(([key, g]) => ({
    key,
    name: g.name,
    avgMs: g.ms.reduce((a, b) => a + b, 0) / g.ms.length,
    shortestMs: Math.min(...g.ms),
    longestMs: Math.max(...g.ms),
    lastMs: g.ms[0],
    lastAt: g.lastAt,
    n: g.ms.length,
    order: g.order
  }));
  return out.sort((a, b) => {
    if (a.order != null && b.order != null) return a.order - b.order;
    if (a.order != null) return -1;
    if (b.order != null) return 1;
    return b.lastAt.localeCompare(a.lastAt);
  });
}
