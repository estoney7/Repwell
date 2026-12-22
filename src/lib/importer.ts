// Import workout history from other apps' exports (CSV, TSV, flat JSON, or a ZIP
// holding one of those). Column names differ between apps, so the user confirms a
// column mapping; common names (Strong style, Hevy style and similar) are guessed.
import { fromDisplay } from './calc';
import { normaliseName } from './library';
import { importMergeTarget } from './importMerge';
import { isTimedSet } from './calc';
import type { Exercise, LoggedSet, SetType, Unit, Workout, WorkoutEntry } from './types';

export type Table = { headers: string[]; rows: string[][] };

export function sniffDelimiter(text: string): string {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const counts = [',', '\t', ';'].map((d) => [d, first.split(d).length] as const);
  return counts.sort((a, b) => b[1] - a[1])[0][0];
}

/** RFC 4180 style parser: quoted fields, doubled quotes, newlines inside quotes. */
export function parseDelimited(text: string, delimiter = sniffDelimiter(text)): Table {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  const [headers = [], ...rest] = rows;
  return { headers: headers.map((h) => h.trim()), rows: rest };
}

/** Flat JSON: an array of objects (or { something: [...] }) becomes a table. */
export function jsonToTable(text: string): Table {
  let data = JSON.parse(text);
  if (!Array.isArray(data)) data = Object.values(data).find(Array.isArray) ?? [];
  const objs = (data as any[]).filter((x) => x && typeof x === 'object');
  const headers = [...new Set(objs.flatMap((o) => Object.keys(o)))];
  return { headers, rows: objs.map((o) => headers.map((h) => (o[h] == null ? '' : String(o[h])))) };
}

export type Field = 'date' | 'endDate' | 'workout' | 'exercise' | 'setOrder' | 'setType' | 'weight' | 'weightKg' | 'weightLb' | 'reps' | 'seconds' | 'rpe' | 'rir' | 'notes' | 'workoutNotes' | 'duration';

export const FIELD_LABELS: Record<Field, string> = {
  date: 'Date or start time',
  endDate: 'End time',
  workout: 'Workout name',
  exercise: 'Exercise name',
  setOrder: 'Set number',
  setType: 'Set type (warmup etc.)',
  weight: 'Weight (unit chosen below)',
  weightKg: 'Weight in kg',
  weightLb: 'Weight in lb',
  reps: 'Reps',
  seconds: 'Set time (planks, holds, carries)',
  rpe: 'RPE',
  rir: 'RIR (reps in reserve)',
  notes: 'Set or exercise notes',
  workoutNotes: 'Workout notes',
  duration: 'Workout duration'
};

const GUESSES: Record<Field, string[]> = {
  date: ['date', 'start time', 'start_time', 'started', 'workout date', 'datetime', 'start'],
  endDate: ['end time', 'end_time', 'ended', 'end'],
  workout: ['workout name', 'workout', 'title', 'routine', 'session', 'workout_name', 'name of workout'],
  exercise: ['exercise name', 'exercise', 'exercise_title', 'exercise title', 'movement', 'lift', 'exercise_name'],
  setOrder: ['set order', 'set', 'set_index', 'set index', 'set number', 'set #', 'set_number'],
  setType: ['set type', 'set_type', 'type'],
  weight: ['weight', 'load', 'weight lifted'],
  weightKg: ['weight_kg', 'weight (kg)', 'kg', 'weight kg'],
  weightLb: ['weight_lbs', 'weight_lb', 'weight (lb)', 'weight (lbs)', 'lbs', 'lb', 'weight lbs'],
  reps: ['reps', 'repetitions', 'rep', 'reps completed'],
  seconds: ['seconds', 'duration_seconds', 'set time', 'set duration', 'time (s)', 'time (seconds)', 'hold time'],
  rpe: ['rpe'],
  rir: ['rir', 'reps in reserve'],
  notes: ['notes', 'exercise_notes', 'exercise notes', 'set notes', 'note'],
  workoutNotes: ['workout notes', 'workout_notes', 'description'],
  duration: ['duration', 'workout duration', 'time']
};

export type Mapping = Partial<Record<Field, number>>;

export function guessMapping(headers: string[]): Mapping {
  const m: Mapping = {};
  const norm = headers.map((h) => h.trim().toLowerCase());
  const used = new Set<number>();
  for (const f of Object.keys(GUESSES) as Field[]) {
    const i = norm.findIndex((h, idx) => !used.has(idx) && GUESSES[f].includes(h));
    if (i >= 0) {
      m[f] = i;
      used.add(i);
    }
  }
  return m;
}

export type DateOrder = 'auto' | 'dmy' | 'mdy';

/** Parses ISO, "2026-05-11 18:30", "11 May 2026, 18:30", "05/11/2026 6:30 PM" and similar. */
export function parseDate(raw: string, order: DateOrder = 'auto'): Date | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d{10,13}$/.test(s)) return new Date(Number(s) * (s.length === 10 ? 1000 : 1));
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 12), +(m[5] ?? 0), +(m[6] ?? 0));
  m = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?)?/i);
  if (m) {
    let a = +m[1], b = +m[2];
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    const dmy = order === 'dmy' || (order === 'auto' && a > 12);
    const [day, month] = dmy ? [a, b] : [b, a];
    let h = +(m[4] ?? 12);
    if (m[7]) h = (h % 12) + (/p/i.test(m[7]) ? 12 : 0);
    return new Date(y, month - 1, day, h, +(m[5] ?? 0), +(m[6] ?? 0));
  }
  const d = new Date(s.replace(/,(?=\s*\d{1,2}:)/, ''));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function parseDurationSec(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (m) return m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
  let sec = 0;
  let found = false;
  for (const [, n, u] of s.matchAll(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minutes|s|sec|secs|seconds)\b/g)) {
    found = true;
    sec += +n * (u.startsWith('h') ? 3600 : u.startsWith('m') ? 60 : 1);
  }
  if (found) return sec;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const num = (s: string | undefined): number | null => {
  if (s == null) return null;
  const t = s.trim().replace(/[^\d.,-]/g, '').replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

function setTypeFrom(s: string | undefined): SetType {
  const t = (s ?? '').trim().toLowerCase();
  if (/warm|^w$/.test(t)) return 'warmup';
  if (/drop|^d$/.test(t)) return 'drop';
  if (/fail|^f$/.test(t)) return 'failure';
  return 'normal';
}

/** Deterministic id so importing the same file twice never makes duplicates. */
export function stableId(...parts: string[]): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  const s = parts.join('\u0001');
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  const hex = (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).padEnd(32, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-imp${hex.slice(20, 29)}`;
}

export interface ImportOptions {
  mapping: Mapping;
  unit: Unit;
  dateOrder: DateOrder;
  /** Imported exercise name -> Repwell exercise id. */
  exerciseMap: Map<string, string>;
  sourceLabel: string;
}

export interface ParsedImport {
  workouts: Workout[];
  skippedRows: number;
  problems: string[];
}

export function distinctExerciseNames(t: Table, mapping: Mapping): string[] {
  if (mapping.exercise == null) return [];
  return [...new Set(t.rows.map((r) => (r[mapping.exercise!] ?? '').trim()).filter(Boolean))];
}

const ABBREV: Record<string, string> = { bb: 'barbell', db: 'dumbbell', kb: 'kettlebell', ohp: 'overhead press', rdl: 'romanian deadlift', pullup: 'pull up', pullups: 'pull up', chinup: 'chin up', chinups: 'chin up', pushup: 'push up', pushups: 'push up' };
const NOTE_WORDS = /\((hypertrophy|strength|timed|heavy|light|power|pump|volume|warm ?up)\)/gi;

/** Normalised name for matching: abbreviations expanded, plurals and training notes dropped. */
export function matchKey(name: string) {
  return normaliseName(name.replace(NOTE_WORDS, ' '))
    .split(' ')
    .map((w) => ABBREV[w] ?? w)
    .join(' ')
    .split(' ')
    .map((w) => (w.length > 2 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .join(' ');
}

/**
 * Best guess of a Repwell exercise for an imported name. Exact match first (your own
 * exercises win), then the "Bench Press (Barbell)" form flipped, then the closest name that
 * contains every word. A candidate that adds a variation word the import did not mention,
 * such as "reverse" or "decline", is not used; that name becomes a custom exercise instead.
 */
export function matchExercise(name: string, all: Exercise[]): Exercise | undefined {
  const n = matchKey(name);
  const keyed = all.map((e) => ({ e, k: matchKey(e.name) }));
  const custom = keyed.find((x) => x.k === n && x.e.source === 'custom');
  // A retired program exercise points at the library exercise that replaced it.
  if (custom?.e.aliasOf) return all.find((e) => e.id === custom.e.aliasOf) ?? custom.e;
  if (custom) return custom.e;
  // A known one off name from an earlier import goes to the exercise it was merged into.
  const merged = importMergeTarget(n, matchKey);
  const mergedHit = merged && all.find((e) => e.id === merged);
  if (mergedHit) return mergedHit;
  const exact = keyed.find((x) => x.k === n);
  if (exact) return exact.e;
  const m = name.replace(NOTE_WORDS, ' ').match(/^(.*)\(([^)]+)\)\s*$/);
  if (m) {
    const flipped = matchKey(`${m[2]} ${m[1]}`);
    const hit = keyed.find((x) => x.k === flipped);
    if (hit) return hit.e;
  }
  const target = m ? matchKey(`${m[2]} ${m[1]}`) : n;
  const words = target.split(' ').filter((w) => w.length > 1);
  const want = new Set(target.split(' '));
  const cost = (k: string) => k.split(' ').filter((w) => !want.has(w)).reduce((c, w) => c + (MODIFIERS.has(w) ? 10 : 1), 0);
  const best = keyed
    .filter((x) => words.every((w) => x.k.split(' ').includes(w)))
    .map((x) => ({ ...x, c: cost(x.k) }))
    .sort((a, b) => a.c - b.c || a.e.name.length - b.e.name.length)[0];
  if (best && best.c < 10) return best.e;
  // "Barbell Romanian Deadlift" -> "Romanian Deadlift" when that one is a barbell exercise.
  const eq = target.split(' ')[0];
  if (EQUIPMENT_WORDS[eq]) {
    const rest = target.split(' ').slice(1);
    const restSet = new Set(rest);
    const alt = keyed
      .filter((x) => x.e.equipment === EQUIPMENT_WORDS[eq] && rest.every((w) => x.k.split(' ').includes(w)))
      .map((x) => ({ ...x, c: x.k.split(' ').filter((w) => !restSet.has(w)).reduce((c, w) => c + (MODIFIERS.has(w) ? 10 : 1), 0) }))
      .sort((a, b) => a.c - b.c || a.e.name.length - b.e.name.length)[0];
    if (alt && alt.c < 10) return alt.e;
  }
  return undefined;
}
const EQUIPMENT_WORDS: Record<string, string> = { barbell: 'barbell', dumbbell: 'dumbbell', cable: 'cable', machine: 'machine', kettlebell: 'kettlebells' };

/** Known export layouts, so they import without changing anything. */
export type KnownFormat = 'caliber-strength' | 'caliber-cardio' | null;
export function detectFormat(headers: string[]): KnownFormat {
  const h = headers.map((x) => x.trim().toLowerCase()).join('|');
  if (h === 'date|title|exercise|set #|reps|weight|time') return 'caliber-strength';
  if (h.startsWith('date|title|distance|time|calories')) return 'caliber-cardio';
  return null;
}

const MODIFIERS = new Set(['decline', 'incline', 'close', 'wide', 'reverse', 'smith', 'machine', 'one', 'single', 'arm', 'leg', 'lying', 'kneeling', 'band', 'bands', 'chains', 'pause', 'deficit', 'sumo', 'front', 'box', 'jump', 'speed', 'floor', 'board', 'partial', 'guillotine', 'neutral', 'alternate', 'cable', 'dumbbell', 'kettlebell', 'leverage', 'side', 'behind', 'neck', 'overhead', 'seated', 'hack', 'split', 'zercher', 'overhand', 'underhand', 'preacher', 'hammer', 'rack', 'pin', 'plate', 'spider', 'concentration', 'drag', 'bent', 'stiff', 'romanian', 'goblet', 'landmine', 'band', 'assisted', 'weighted', 'negative']);

export function buildWorkouts(t: Table, o: ImportOptions): ParsedImport {
  const { mapping: m } = o;
  const get = (r: string[], f: Field) => (m[f] == null ? undefined : r[m[f]!]);
  const problems: string[] = [];
  // Runs, rides and rows with a distance are cardio and stay out, as before; a timed set has none.
  const distanceCol = t.headers.findIndex((h) => /^distance/i.test(h));
  let skipped = 0;
  const groups = new Map<string, { start: Date; end: Date | null; name: string; notes: string; durationSec: number | null; rows: string[][] }>();

  for (const r of t.rows) {
    const rawDate = get(r, 'date') ?? '';
    const start = parseDate(rawDate, o.dateOrder);
    const exName = (get(r, 'exercise') ?? '').trim();
    if (!start || !exName) {
      skipped++;
      continue;
    }
    const name = (get(r, 'workout') ?? '').trim() || 'Imported workout';
    const key = `${rawDate.trim()}|${name}`;
    let g = groups.get(key);
    if (!g) {
      const end = parseDate(get(r, 'endDate') ?? '', o.dateOrder);
      g = { start, end, name, notes: (get(r, 'workoutNotes') ?? '').trim(), durationSec: parseDurationSec(get(r, 'duration') ?? ''), rows: [] };
      groups.set(key, g);
    }
    g.rows.push(r);
  }

  const workouts: Workout[] = [];
  for (const [key, g] of groups) {
    const wid = stableId(o.sourceLabel, key);
    const entries: WorkoutEntry[] = [];
    let current: WorkoutEntry | null = null;
    let lastExName = '';
    g.rows.forEach((r, i) => {
      const exName = (get(r, 'exercise') ?? '').trim();
      const exerciseId = o.exerciseMap.get(exName);
      if (!exerciseId) {
        skipped++;
        return;
      }
      if (!current || exName !== lastExName) {
        current = { id: stableId(wid, 'e', String(entries.length)), exerciseId, restSec: 0, supersetId: null, notes: '', sets: [] };
        entries.push(current);
        lastExName = exName;
      }
      let weightKg: number | null = null;
      if (m.weightKg != null && num(get(r, 'weightKg')) != null) weightKg = num(get(r, 'weightKg'));
      else if (m.weightLb != null && num(get(r, 'weightLb')) != null) weightKg = fromDisplay(num(get(r, 'weightLb')), 'lb');
      else weightKg = fromDisplay(num(get(r, 'weight')), o.unit);
      const reps = num(get(r, 'reps'));
      // A set done for time: only when the row has no reps (some apps write 0 in the unused column).
      const sec = reps ? null : parseDurationSec(get(r, 'seconds') ?? '');
      const note = (get(r, 'notes') ?? '').trim();
      if (note && !current.notes.includes(note)) current.notes = current.notes ? `${current.notes}; ${note}` : note;
      const rir = num(get(r, 'rir'));
      const rpe = num(get(r, 'rpe')) ?? (rir != null && rir >= 0 && rir <= 9 ? 10 - rir : null);
      const set: LoggedSet = {
        id: stableId(wid, 'r', String(i)),
        type: setTypeFrom(get(r, 'setType')),
        weightKg: weightKg != null && weightKg > 0 ? weightKg : weightKg === 0 ? null : weightKg,
        reps: sec ? null : reps != null ? Math.round(reps) : null,
        ...(sec && sec > 0 ? { sec: Math.round(sec) } : {}),
        rpe: rpe != null && rpe >= 1 && rpe <= 10 ? rpe : null,
        done: true,
        completedAt: null
      };
      const cardio = distanceCol >= 0 && (num(r[distanceCol]) ?? 0) > 0;
      if (set.reps == null && set.weightKg == null && (cardio || !isTimedSet(set))) return; // cardio or empty rows
      current.sets.push(set);
    });
    const kept = entries.filter((e) => e.sets.length).map((e) => (e.sets.every(isTimedSet) ? { ...e, timed: true } : e));
    if (!kept.length) continue;
    // No end time or length in the file: start and end are the same, which the app reads as "length not known".
    const end = g.end ?? (g.durationSec ? new Date(g.start.getTime() + g.durationSec * 1000) : g.start);
    workouts.push({
      id: wid,
      name: g.name,
      templateId: null,
      gymId: null,
      startedAt: g.start.toISOString(),
      endedAt: end.toISOString(),
      notes: g.notes,
      entries: kept,
      updatedAt: new Date(0).toISOString()
    });
  }
  if (!workouts.length) problems.push('No workouts could be built. Check that the date and exercise columns are mapped.');
  return { workouts: workouts.sort((a, b) => a.startedAt.localeCompare(b.startedAt)), skippedRows: skipped, problems };
}

/**
 * Possible duplicates of workouts already here:
 * - the same workout from an earlier import (same source, date and title, so the same id);
 * - one that started within 10 minutes with the same number of sets;
 * - one on the same day with the same name, or with at least half of the same exercises.
 *   This catches a later export of the same history where a set was edited, and a
 *   workout logged in Repwell that also came in from another app (Caliber gives dates only).
 */
export function findDuplicates(incoming: Workout[], existing: Workout[]): Set<string> {
  const dupes = new Set<string>();
  const sets = (w: Workout) => w.entries.reduce((n, e) => n + e.sets.length, 0);
  const day = (iso: string) => new Date(iso).toDateString();
  const ids = new Set(existing.map((w) => w.id));
  const byDay = new Map<string, Workout[]>();
  for (const x of existing) {
    const k = day(x.startedAt);
    byDay.set(k, [...(byDay.get(k) ?? []), x]);
  }
  const norm = (n: string) => n.trim().toLowerCase();
  for (const w of incoming) {
    if (ids.has(w.id)) {
      dupes.add(w.id);
      continue;
    }
    const t = new Date(w.startedAt).getTime();
    const same = byDay.get(day(w.startedAt)) ?? [];
    const exs = new Set(w.entries.map((e) => e.exerciseId));
    const hit = existing.some((x) => Math.abs(new Date(x.startedAt).getTime() - t) < 10 * 60000 && sets(x) === sets(w)) ||
      same.some((x) => {
        if (norm(x.name) === norm(w.name)) return true;
        const shared = x.entries.filter((e) => exs.has(e.exerciseId)).length;
        return exs.size > 0 && shared / exs.size >= 0.5;
      });
    if (hit) dupes.add(w.id);
  }
  return dupes;
}

/**
 * Set times for workouts that are already here (2.47). Earlier versions left the times of
 * timed sets out of an import, so those sets have a weight and nothing else. Importing the
 * same file again finds them by set, or by day, workout name, exercise and order, and fills
 * the time in. Nothing that is already filled in is changed.
 */
export function fillTimes(incoming: Workout[], existing: Workout[]): { workouts: Workout[]; sets: number } {
  const day = (w: Workout) => `${new Date(w.startedAt).toDateString()}|${w.name.trim().toLowerCase()}`;
  const byId = new Map(existing.map((w) => [w.id, w]));
  const byDay = new Map(existing.map((w) => [day(w), w]));
  const same = (a: number | null, b: number | null) => Math.abs((a ?? 0) - (b ?? 0)) < 0.05;
  const changed = new Map<string, Workout>();
  let sets = 0;
  for (const w of incoming) {
    if (!w.entries.some((e) => e.sets.some(isTimedSet))) continue;
    const at = byId.get(w.id) ?? byDay.get(day(w));
    if (!at) continue;
    const copy = changed.get(at.id) ?? structuredClone(at);
    const open = (s: LoggedSet) => s.reps == null && s.sec == null;
    let hits = 0;
    for (const e of w.entries)
      e.sets.forEach((s, i) => {
        if (!isTimedSet(s)) return;
        const target =
          copy.entries.flatMap((x) => x.sets).find((x) => x.id === s.id && open(x)) ??
          copy.entries.filter((x) => x.exerciseId === e.exerciseId).map((x) => x.sets[i]).find((x) => x && open(x) && same(x.weightKg, s.weightKg));
        if (!target) return;
        target.sec = s.sec;
        hits++;
      });
    if (!hits) continue;
    for (const e of copy.entries) if (e.timed == null && e.sets.length && e.sets.every(isTimedSet)) e.timed = true;
    changed.set(at.id, copy);
    sets += hits;
  }
  return { workouts: [...changed.values()], sets };
}

/** Reads a picked file into a table. ZIPs: the first CSV, TSV or JSON inside is used. */
export async function readImportFile(file: File): Promise<{ table: Table; innerName: string; isRepwellBackup: boolean; text: string }> {
  let name = file.name;
  let text: string;
  if (/\.zip$/i.test(name) || file.type === 'application/zip') {
    const { unzipSync, strFromU8 } = await import('fflate');
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const inner = Object.keys(files).find((n) => /\.(csv|tsv|txt|json)$/i.test(n) && !n.startsWith('__MACOSX'));
    if (!inner) throw new Error('No CSV, TSV or JSON file was found inside the ZIP.');
    name = inner;
    text = strFromU8(files[inner]);
  } else text = await file.text();
  const trimmed = text.trimStart();
  if (/\.json$/i.test(name) || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const isRepwellBackup = /"format"\s*:\s*"repwell-backup"/.test(text.slice(0, 2000));
    return { table: isRepwellBackup ? { headers: [], rows: [] } : jsonToTable(text), innerName: name, isRepwellBackup, text };
  }
  return { table: parseDelimited(text), innerName: name, isRepwellBackup: false, text };
}
