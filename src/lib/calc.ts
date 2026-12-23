import type { LoggedSet, Unit, Workout } from './types';

export const KG_PER_LB = 0.45359237;

export function toDisplay(kg: number | null, unit: Unit): number | null {
  if (kg == null) return null;
  const v = unit === 'kg' ? kg : kg / KG_PER_LB;
  return Math.round(v * 100) / 100;
}

export function fromDisplay(value: number | null, unit: Unit): number | null {
  if (value == null || Number.isNaN(value)) return null;
  return unit === 'kg' ? value : value * KG_PER_LB;
}

/** One decimal, or two for quarter steps such as 21.25, so small plates are not rounded away. */
export function formatWeight(kg: number | null, unit: Unit): string {
  const v = toDisplay(kg, unit);
  if (v == null) return '';
  if (Number.isInteger(v)) return String(v);
  return Number.isInteger(v * 4) ? String(v) : v.toFixed(1).replace(/\.0$/, '');
}

/**
 * Estimated one rep max, Epley formula: weight x (1 + reps / 30).
 * One rep returns the weight itself. Returns null when it cannot be estimated.
 * Estimates above about 12 reps get unreliable; the UI flags those.
 */
export function epley1RM(weightKg: number | null, reps: number | null): number | null {
  if (weightKg == null || reps == null || weightKg <= 0 || reps <= 0) return null;
  if (reps === 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

/** A set counted in seconds (a plank, hold or carry) instead of reps. */
export const isTimedSet = (s: Pick<LoggedSet, 'sec'>): boolean => s.sec != null && s.sec > 0;

/** Sets that count toward sets, muscle volume and records: done, not warmups, with reps or a time. */
export function isWorkingSet(s: LoggedSet): boolean {
  return s.done && s.type !== 'warmup' && ((s.reps ?? 0) > 0 || isTimedSet(s));
}

export interface ExerciseRecords {
  heaviestKg: number | null;
  best1RMKg: number | null;
  bestSetVolumeKg: number | null;
  mostReps: number | null;
  /** Best reps achieved at each weight (kg rounded to 0.01), for rep PRs. */
  repsAtWeight: Map<string, number>;
  /** Most reps in a set done with no added weight, such as pull ups (2.47). */
  bodyweightReps: number | null;
  /** Timed sets are kept apart from sets of reps (2.47). */
  longestSec: number | null;
  heaviestTimedKg: number | null;
  timed: { kg: number; sec: number }[];
}

const wKey = (kg: number) => (Math.round(kg * 100) / 100).toFixed(2);

export function emptyRecords(): ExerciseRecords {
  return { heaviestKg: null, best1RMKg: null, bestSetVolumeKg: null, mostReps: null, repsAtWeight: new Map(), bodyweightReps: null, longestSec: null, heaviestTimedKg: null, timed: [] };
}

export function addSetToRecords(r: ExerciseRecords, s: LoggedSet): void {
  if (!isWorkingSet(s)) return;
  if (isTimedSet(s)) {
    const kg = Math.max(0, s.weightKg ?? 0);
    r.longestSec = Math.max(r.longestSec ?? 0, s.sec!);
    r.heaviestTimedKg = Math.max(r.heaviestTimedKg ?? 0, kg);
    r.timed.push({ kg, sec: s.sec! });
    return;
  }
  const reps = s.reps!;
  if (!s.weightKg) r.bodyweightReps = Math.max(r.bodyweightReps ?? 0, reps);
  r.mostReps = Math.max(r.mostReps ?? 0, reps);
  if (s.weightKg != null && s.weightKg > 0) {
    r.heaviestKg = Math.max(r.heaviestKg ?? 0, s.weightKg);
    const e = epley1RM(s.weightKg, reps)!;
    r.best1RMKg = Math.max(r.best1RMKg ?? 0, e);
    r.bestSetVolumeKg = Math.max(r.bestSetVolumeKg ?? 0, s.weightKg * reps);
    const k = wKey(s.weightKg);
    r.repsAtWeight.set(k, Math.max(r.repsAtWeight.get(k) ?? 0, reps));
  }
}

/** Records for one exercise across workouts, optionally excluding one workout. */
export function recordsFor(exerciseId: string, workouts: Workout[], excludeWorkoutId?: string): ExerciseRecords {
  const r = emptyRecords();
  for (const w of workouts) {
    if (w.id === excludeWorkoutId) continue;
    for (const e of w.entries) if (e.exerciseId === exerciseId) for (const s of e.sets) addSetToRecords(r, s);
  }
  return r;
}

export type PRKind = 'weight' | '1rm' | 'volume' | 'reps' | 'time';

/**
 * Which records a set beats, compared with prior history. First ever set is not a PR.
 * With no added weight (2.47), more reps than any earlier set without weight is a rep PR,
 * and the first set with weight added is a weight PR. A timed set (2.47) is a time PR when
 * it lasts longer than any earlier one at that weight or heavier.
 */
export function prsForSet(s: LoggedSet, prior: ExerciseRecords): PRKind[] {
  if (!isWorkingSet(s)) return [];
  if (isTimedSet(s)) {
    if (prior.longestSec == null) return [];
    const kg = Math.max(0, s.weightKg ?? 0);
    if (kg > prior.heaviestTimedKg! + 1e-6) return ['weight'];
    return s.sec! > Math.max(...prior.timed.filter((x) => x.kg >= kg - 0.01).map((x) => x.sec)) ? ['time'] : [];
  }
  if (!s.weightKg) return prior.bodyweightReps != null && s.reps! > prior.bodyweightReps ? ['reps'] : [];
  if (s.weightKg < 0) return [];
  if (prior.heaviestKg == null) return prior.bodyweightReps != null ? ['weight'] : [];
  const out: PRKind[] = [];
  const eps = 1e-6;
  if (s.weightKg > prior.heaviestKg + eps) out.push('weight');
  const e = epley1RM(s.weightKg, s.reps)!;
  if (prior.best1RMKg != null && e > prior.best1RMKg + eps) out.push('1rm');
  if (prior.bestSetVolumeKg != null && s.weightKg * s.reps! > prior.bestSetVolumeKg + eps) out.push('volume');
  const prevReps = prior.repsAtWeight.get(wKey(s.weightKg));
  if (prevReps != null && s.reps! > prevReps) out.push('reps');
  return out;
}

/** PRs set within one workout, evaluated set by set in order against earlier history. */
export function prsInWorkout(w: Workout, history: Workout[]): Map<string, PRKind[]> {
  const result = new Map<string, PRKind[]>();
  const before = history.filter((h) => h.id !== w.id && h.startedAt < w.startedAt);
  const running = new Map<string, ExerciseRecords>();
  for (const e of w.entries) {
    let r = running.get(e.exerciseId);
    if (!r) {
      r = recordsFor(e.exerciseId, before);
      running.set(e.exerciseId, r);
    }
    for (const s of e.sets) {
      const p = prsForSet(s, r);
      if (p.length) result.set(s.id, p);
      addSetToRecords(r, s);
    }
  }
  return result;
}

/** Total lifted. factor gives how many times each exercise's logged weight counts (2 for a pair of dumbbells, see lib/load.ts). */
export function workoutVolumeKg(w: Workout, factor: (exerciseId: string) => number = () => 1): number {
  let v = 0;
  for (const e of w.entries) {
    const f = factor(e.exerciseId);
    for (const s of e.sets) if (isWorkingSet(s) && s.weightKg) v += s.weightKg * (s.reps ?? 0) * f;
  }
  return v;
}

export function workoutSetCount(w: Workout): number {
  let n = 0;
  for (const e of w.entries) for (const s of e.sets) if (isWorkingSet(s)) n++;
  return n;
}

export function formatDuration(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Plates per side for a target barbell weight, greedy from the largest plate.
 * Returns the plates and any remainder that could not be loaded.
 */
export function platesPerSide(target: number, bar: number, plates: number[]): { plates: number[]; remainder: number } {
  let side = (target - bar) / 2;
  const out: number[] = [];
  if (side <= 0) return { plates: out, remainder: Math.max(0, side * 2) };
  for (const p of [...plates].sort((a, b) => b - a)) {
    while (side + 1e-9 >= p) {
      out.push(p);
      side -= p;
    }
  }
  return { plates: out, remainder: Math.round(side * 2 * 1000) / 1000 };
}

/**
 * Muscle volume attribution: each working set counts 1 set for every primary
 * muscle of the exercise and 0.5 set for every secondary muscle.
 */
export const PRIMARY_SET_WEIGHT = 1;
export const SECONDARY_SET_WEIGHT = 0.5;

export interface MuscleInfo {
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

/** Monday 00:00 local time of the week containing d. */
export function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - day);
  return x;
}

export function muscleSets(workouts: Workout[], info: (exerciseId: string) => MuscleInfo | undefined, from: Date, to: Date): Map<string, number> {
  const out = new Map<string, number>();
  const add = (m: string, v: number) => out.set(m, (out.get(m) ?? 0) + v);
  for (const w of workouts) {
    const t = new Date(w.startedAt);
    if (!w.endedAt || t < from || t >= to) continue;
    for (const e of w.entries) {
      const ex = info(e.exerciseId);
      if (!ex) continue;
      const n = e.sets.filter(isWorkingSet).length;
      if (!n) continue;
      ex.primaryMuscles.forEach((m) => add(m, n * PRIMARY_SET_WEIGHT));
      ex.secondaryMuscles.forEach((m) => add(m, n * SECONDARY_SET_WEIGHT));
    }
  }
  return out;
}

/** The same count for sets still to do: what a template trains (2.48). */
export function plannedMuscles(items: { exerciseId: string; sets: { type: string }[] }[], info: (exerciseId: string) => MuscleInfo | undefined): Map<string, number> {
  const out = new Map<string, number>();
  for (const i of items) {
    const ex = info(i.exerciseId);
    const n = i.sets.filter((s) => s.type !== 'warmup').length;
    if (!ex || !n) continue;
    for (const m of ex.primaryMuscles) out.set(m, (out.get(m) ?? 0) + n * PRIMARY_SET_WEIGHT);
    for (const m of ex.secondaryMuscles) out.set(m, (out.get(m) ?? 0) + n * SECONDARY_SET_WEIGHT);
  }
  return out;
}

/** Display only: a total like 143719.4 lb as "143,719", or "144k" when compact. */
export function formatTotal(kg: number, unit: Unit, compact = false): string {
  const v = toDisplay(kg, unit) ?? 0;
  if (compact && v >= 10000) return `${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}k`;
  return Math.round(v).toLocaleString('en-CA');
}

/**
 * Effort is shown as RIR (reps in reserve) but stored as RPE, so older sets and
 * imports keep their values: RIR = 10 - RPE, so RPE 8 is RIR 2. RIR 4 or more is
 * shown as "4+". No calculation (1RM, records, volume) uses effort.
 */
export function rirFromRpe(rpe: number | null | undefined): number | null {
  return rpe == null ? null : Math.max(0, 10 - rpe);
}
export function rpeFromRir(rir: number | null): number | null {
  return rir == null ? null : Math.min(10, Math.max(1, 10 - rir));
}
export function rirLabel(rpe: number | null | undefined): string {
  const r = rirFromRpe(rpe);
  if (r == null) return '';
  return r >= 4 ? '4+' : String(r);
}
