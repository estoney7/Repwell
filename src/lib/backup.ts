import { db, getSettings } from './db';
import type { Exercise, GymProfile, LoggedSet, Settings, Template, Workout, WorkoutEntry } from './types';
import { DEFAULT_SETTINGS } from './types';
import { nowIso } from './ids';
import { MEASURES, syncProfileWeight, type BodyEntry, type Measure } from './body';

export const BACKUP_FORMAT = 'repwell-backup';
export const BACKUP_VERSION = 1;

export interface BackupData {
  customExercises: Exercise[];
  templates: Template[];
  workouts: Workout[];
  /** Added in app 2.1; optional so older backup files still load. */
  gyms: GymProfile[];
  /** Body log, added in app 2.30; optional so older backup files still load. */
  body: BodyEntry[];
  settings: Settings;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  appVersion: string;
  counts: { customExercises: number; templates: number; workouts: number; gyms?: number; body?: number };
  data: BackupData;
}

export async function buildBackup(): Promise<BackupFile> {
  const [customExercises, templates, workouts, gyms, body, settings] = await Promise.all([
    db.customExercises.toArray(),
    db.templates.toArray(),
    db.workouts.toArray(),
    db.gyms.toArray(),
    db.body.toArray(),
    getSettings()
  ]);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: nowIso(),
    appVersion: __APP_VERSION__,
    counts: { customExercises: customExercises.length, templates: templates.length, workouts: workouts.length, gyms: gyms.length, body: body.length },
    data: { customExercises, templates, workouts, gyms, body, settings }
  };
}

export class BackupError extends Error {}

const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const SET_TYPES = ['normal', 'warmup', 'drop', 'failure'];
const setType = (v: unknown) => (SET_TYPES.includes(v as string) ? (v as LoggedSet['type']) : 'normal');
const repRange = (v: any) =>
  v && typeof v.low === 'number' && typeof v.high === 'number' && v.low > 0 && v.high >= v.low ? { repRange: { low: v.low, high: v.high } } : {};
const timed = (v: unknown) => (typeof v === 'boolean' ? { timed: v } : {});

function cleanSet(s: any): LoggedSet {
  if (!s || typeof s.id !== 'string') throw new BackupError('A set is missing its id.');
  return {
    id: s.id,
    type: setType(s.type),
    weightKg: num(s.weightKg),
    reps: num(s.reps),
    ...(num(s.sec) != null ? { sec: num(s.sec) } : {}),
    rpe: num(s.rpe),
    done: Boolean(s.done),
    completedAt: typeof s.completedAt === 'string' ? s.completedAt : null
  };
}

function cleanEntry(e: any): WorkoutEntry {
  if (!e || typeof e.id !== 'string' || typeof e.exerciseId !== 'string') throw new BackupError('A workout exercise is missing its id.');
  return {
    id: e.id,
    exerciseId: e.exerciseId,
    restSec: num(e.restSec) ?? DEFAULT_SETTINGS.defaultRestSec,
    supersetId: typeof e.supersetId === 'string' ? e.supersetId : null,
    notes: str(e.notes),
    target: str(e.target) || undefined,
    ...repRange(e.repRange),
    ...timed(e.timed),
    sets: arr(e.sets).map(cleanSet)
  };
}

function cleanWorkout(w: any): Workout {
  if (!w || typeof w.id !== 'string' || typeof w.startedAt !== 'string') throw new BackupError('A workout is missing its id or start time.');
  return {
    id: w.id,
    name: str(w.name, 'Workout'),
    templateId: typeof w.templateId === 'string' ? w.templateId : null,
    gymId: typeof w.gymId === 'string' ? w.gymId : null,
    startedAt: w.startedAt,
    endedAt: typeof w.endedAt === 'string' ? w.endedAt : null,
    notes: str(w.notes),
    entries: arr(w.entries).map(cleanEntry),
    ...(w.eased === 'comeback' || w.eased === 'deload' ? { eased: w.eased } : {}),
    updatedAt: str(w.updatedAt, w.startedAt)
  };
}

function cleanTemplate(t: any): Template {
  if (!t || typeof t.id !== 'string') throw new BackupError('A template is missing its id.');
  return {
    id: t.id,
    name: str(t.name, 'Template'),
    notes: str(t.notes),
    createdAt: str(t.createdAt, nowIso()),
    updatedAt: str(t.updatedAt, nowIso()),
    archived: Boolean(t.archived),
    program: str(t.program) || undefined,
    programOrder: num(t.programOrder) ?? undefined,
    items: arr<any>(t.items).map((i) => {
      if (!i || typeof i.id !== 'string' || typeof i.exerciseId !== 'string') throw new BackupError('A template exercise is missing its id.');
      return {
        id: i.id,
        exerciseId: i.exerciseId,
        restSec: num(i.restSec) ?? DEFAULT_SETTINGS.defaultRestSec,
        supersetId: typeof i.supersetId === 'string' ? i.supersetId : null,
        notes: str(i.notes),
        target: str(i.target) || undefined,
        ...repRange(i.repRange),
        ...timed(i.timed),
        sets: arr<any>(i.sets).map((s) => ({ reps: num(s?.reps), ...(num(s?.sec) != null ? { sec: num(s.sec) } : {}), weightKg: num(s?.weightKg), rpe: num(s?.rpe), type: setType(s?.type) }))
      };
    })
  };
}

function cleanExercise(e: any): Exercise {
  if (!e || typeof e.id !== 'string' || typeof e.name !== 'string') throw new BackupError('A custom exercise is missing its id or name.');
  return {
    id: e.id,
    name: e.name,
    category: str(e.category, 'strength'),
    equipment: str(e.equipment, 'other'),
    primaryMuscles: arr<string>(e.primaryMuscles).filter((m) => typeof m === 'string'),
    secondaryMuscles: arr<string>(e.secondaryMuscles).filter((m) => typeof m === 'string'),
    instructions: arr<string>(e.instructions).filter((m) => typeof m === 'string'),
    images: arr<string>(e.images).filter((m) => typeof m === 'string'),
    source: 'custom',
    ...(typeof e.baseId === 'string' && e.baseId.startsWith('lib:') ? { baseId: e.baseId } : {}),
    ...(typeof e.aliasOf === 'string' && e.aliasOf ? { aliasOf: e.aliasOf } : {}),
    notes: str(e.notes),
    archived: Boolean(e.archived),
    createdAt: str(e.createdAt, nowIso()),
    updatedAt: str(e.updatedAt, nowIso())
  };
}

function cleanGym(g: any): GymProfile {
  if (!g || typeof g.id !== 'string') throw new BackupError('A gym profile is missing its id.');
  return {
    id: g.id,
    name: str(g.name, 'Gym'),
    equipment: arr<string>(g.equipment).filter((x) => typeof x === 'string'),
    barKg: num(g.barKg) ?? 20,
    platesKg: arr<number>(g.platesKg).filter((x) => typeof x === 'number' && x > 0),
    notes: str(g.notes),
    createdAt: str(g.createdAt, nowIso()),
    updatedAt: str(g.updatedAt, nowIso())
  };
}

function cleanBody(b: any): BodyEntry {
  if (!b || typeof b.id !== 'string' || typeof b.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) throw new BackupError('A body log entry is missing its id or date.');
  const sizesCm: Partial<Record<Measure, number>> = {};
  for (const m of MEASURES) {
    const v = num(b.sizesCm?.[m.key]);
    if (v != null && v > 0) sizesCm[m.key] = v;
  }
  return {
    id: b.id,
    date: b.date,
    weightKg: num(b.weightKg),
    bodyFat: num(b.bodyFat),
    sizesCm,
    notes: str(b.notes),
    createdAt: str(b.createdAt, nowIso()),
    updatedAt: str(b.updatedAt, nowIso())
  };
}

/** Parse and validate a backup file's text. Throws BackupError with a plain message. */
export function parseBackup(text: string): BackupFile {
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('This file is not valid JSON.');
  }
  if (raw?.format !== BACKUP_FORMAT) throw new BackupError('This is not a Repwell backup file.');
  if (typeof raw.version !== 'number' || raw.version > BACKUP_VERSION)
    throw new BackupError('This backup was made by a newer version of Repwell. Update the app first.');
  const d = raw.data ?? {};
  const data: BackupData = {
    customExercises: arr(d.customExercises).map(cleanExercise),
    templates: arr(d.templates).map(cleanTemplate),
    workouts: arr(d.workouts).map(cleanWorkout),
    gyms: arr(d.gyms).map(cleanGym),
    body: arr(d.body).map(cleanBody),
    settings: { ...DEFAULT_SETTINGS, ...(d.settings ?? {}), id: 'settings' }
  };
  return {
    format: BACKUP_FORMAT,
    version: raw.version,
    exportedAt: str(raw.exportedAt),
    appVersion: str(raw.appVersion),
    counts: { customExercises: data.customExercises.length, templates: data.templates.length, workouts: data.workouts.length, gyms: data.gyms.length, body: data.body.length },
    data
  };
}

export interface ImportResult {
  added: number;
  updated: number;
  unchanged: number;
  /** Settings came from the file too (always on replace; on merge only when this phone had no workouts yet). */
  settings?: boolean;
}

/**
 * merge: records are matched by id; a record replaces the local one only if it is newer.
 * replace: everything local is cleared first. A snapshot is always taken before either.
 * A merge onto a phone with no workouts (new phone, or the app was removed and added again)
 * also brings the settings back: units, gym, schedule, look, strength profile and so on.
 */
export async function restoreBackup(file: BackupFile, mode: 'merge' | 'replace'): Promise<ImportResult> {
  await takeSnapshot(`Before ${mode === 'replace' ? 'replacing with' : 'merging'} backup from ${file.exportedAt.slice(0, 10)}`);
  const result: ImportResult = { added: 0, updated: 0, unchanged: 0 };
  await db.transaction('rw', [db.customExercises, db.templates, db.workouts, db.gyms, db.body, db.settings], async () => {
    // A file that never had settings of its own (a program pack) carries the defaults, dated 1970.
    const ownSettings = file.data.settings.updatedAt > DEFAULT_SETTINGS.updatedAt;
    const newPhone = mode === 'merge' && ownSettings && file.data.workouts.length > 0 && (await db.workouts.count()) === 0;
    if (newPhone) {
      await db.settings.put(file.data.settings);
      result.settings = true;
    }
    if (mode === 'replace') {
      result.settings = true;
      await Promise.all([db.customExercises.clear(), db.templates.clear(), db.workouts.clear(), db.gyms.clear(), db.body.clear()]);
      await db.settings.put(file.data.settings);
    }
    const tables = [
      [db.customExercises, file.data.customExercises],
      [db.templates, file.data.templates],
      [db.workouts, file.data.workouts],
      [db.gyms, file.data.gyms]
    ] as const;
    for (const [table, rows] of tables) {
      for (const row of rows as any[]) {
        const existing = await (table as any).get(row.id);
        if (!existing) {
          await (table as any).put(row);
          result.added++;
        } else if ((row.updatedAt ?? '') > (existing.updatedAt ?? '')) {
          await (table as any).put(row);
          result.updated++;
        } else result.unchanged++;
      }
    }
    // Body log: one entry per day, so an entry made on another phone for the same
    // day (a different id) is matched by date; the newer one wins.
    for (const row of file.data.body ?? []) {
      const existing = (await db.body.get(row.id)) ?? (await db.body.where('date').equals(row.date).first());
      if (!existing) {
        await db.body.put(row);
        result.added++;
      } else if (row.updatedAt > existing.updatedAt) {
        if (existing.id !== row.id) await db.body.delete(existing.id);
        await db.body.put(row);
        result.updated++;
      } else result.unchanged++;
    }
  });
  await syncProfileWeight();
  // Bring older program exercises in the restored data up to date.
  await (await import('./migrations')).runMigrations();
  return result;
}

/** The newest restore points always kept, whatever their age. */
const KEEP_RECENT = 10;
/** Restore points older than this are removed (about 4 months). */
export const SNAPSHOT_MAX_DAYS = 120;

/**
 * Which restore points to delete (2.27). The newest 10 always stay. Beyond those, one
 * per week stays (the newest in that week) for about 4 months, and anything older goes.
 * So there is a daily-ish trail for recent weeks and a weekly one back to 4 months.
 */
export function snapshotsToPrune(list: { id: number; createdAt: string }[], now = new Date()): number[] {
  const sorted = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const cutoff = now.getTime() - SNAPSHOT_MAX_DAYS * 86400000;
  const weeks = new Set<number>();
  const drop: number[] = [];
  sorted.forEach((s, i) => {
    const t = new Date(s.createdAt).getTime();
    const wk = Math.floor((t - 4 * 86400000) / (7 * 86400000)); // weeks starting Monday
    if (i < KEEP_RECENT) {
      weeks.add(wk);
      return;
    }
    if (t < cutoff || weeks.has(wk)) drop.push(s.id);
    else weeks.add(wk);
  });
  return drop;
}

/** Automatic on device restore point. Kept separate from backup files. */
export async function takeSnapshot(reason: string): Promise<void> {
  const b = await buildBackup();
  await db.snapshots.add({ createdAt: b.exportedAt, reason, json: JSON.stringify(b) });
  // Dates and ids only, read from the index, so the stored copies are not loaded.
  const dates = (await db.snapshots.orderBy('createdAt').keys()) as string[];
  const ids = (await db.snapshots.orderBy('createdAt').primaryKeys()) as number[];
  const meta = ids.map((id, i) => ({ id, createdAt: dates[i] }));
  const old = snapshotsToPrune(meta);
  if (old.length) await db.snapshots.bulkDelete(old);
}

export function backupFileName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `repwell-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

/** Flat CSV of every logged set, for spreadsheets. Weights in kg and lb. */
export function workoutsToCsv(workouts: Workout[], exerciseName: (id: string) => string): string {
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [['workout_id', 'date', 'workout', 'exercise', 'set', 'type', 'weight_kg', 'weight_lb', 'reps', 'rpe', 'rir', 'done', 'superset', 'notes', 'seconds']];
  const sorted = [...workouts].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const w of sorted)
    for (const e of w.entries)
      e.sets.forEach((s, i) =>
        rows.push([
          w.id,
          w.startedAt,
          w.name,
          exerciseName(e.exerciseId),
          String(i + 1),
          s.type,
          s.weightKg == null ? '' : (Math.round(s.weightKg * 100) / 100).toString(),
          s.weightKg == null ? '' : (Math.round((s.weightKg / 0.45359237) * 10) / 10).toString(),
          s.reps?.toString() ?? '',
          s.rpe?.toString() ?? '',
          s.rpe != null ? String(Math.max(0, 10 - s.rpe)) : '',
          s.done ? 'yes' : 'no',
          e.supersetId ?? '',
          e.notes,
          s.sec?.toString() ?? ''
        ])
      );
  return rows.map((r) => r.map(esc).join(',')).join('\n');
}
