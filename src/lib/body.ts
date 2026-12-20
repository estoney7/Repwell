import { db, getSettings, saveSettings } from './db';
import { newId, nowIso } from './ids';
import type { Unit } from './types';

/**
 * Body log (2.30): bodyweight and tape measurements, one entry per day. Weight is
 * stored in kg and lengths in cm, like every other weight in the app; the unit
 * setting only changes display (lb shows inches, kg shows cm).
 */
export type Measure = 'waist' | 'chest' | 'hips' | 'neck' | 'shoulders' | 'arm' | 'forearm' | 'thigh' | 'calf';

export const MEASURES: { key: Measure; label: string }[] = [
  { key: 'waist', label: 'Waist' },
  { key: 'chest', label: 'Chest' },
  { key: 'hips', label: 'Hips' },
  { key: 'shoulders', label: 'Shoulders' },
  { key: 'neck', label: 'Neck' },
  { key: 'arm', label: 'Arm' },
  { key: 'forearm', label: 'Forearm' },
  { key: 'thigh', label: 'Thigh' },
  { key: 'calf', label: 'Calf' }
];

export interface BodyEntry {
  id: string;
  /** Local day, YYYY-MM-DD. One entry per day; logging again that day updates it. */
  date: string;
  weightKg: number | null;
  /** Body fat percent, if measured. */
  bodyFat: number | null;
  sizesCm: Partial<Record<Measure, number>>;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type BodyMetric = 'weight' | 'bodyFat' | Measure;

const CM_PER_IN = 2.54;
export const lengthUnit = (u: Unit) => (u === 'lb' ? 'in' : 'cm');
export const cmToDisplay = (cm: number | null | undefined, u: Unit): number | null =>
  cm == null ? null : Math.round((u === 'lb' ? cm / CM_PER_IN : cm) * 10) / 10;
export const cmFromDisplay = (v: number | null, u: Unit): number | null =>
  v == null || !Number.isFinite(v) || v <= 0 ? null : u === 'lb' ? v * CM_PER_IN : v;

export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Noon on that day, so time zone shifts never move it to another date. */
export const dayTime = (day: string) => new Date(`${day}T12:00:00`).getTime();

export function metricValue(e: BodyEntry, m: BodyMetric): number | null {
  if (m === 'weight') return e.weightKg;
  if (m === 'bodyFat') return e.bodyFat;
  return e.sizesCm[m] ?? null;
}

export const isEmptyEntry = (e: Pick<BodyEntry, 'weightKg' | 'bodyFat' | 'sizesCm' | 'notes'>) =>
  e.weightKg == null && e.bodyFat == null && !Object.values(e.sizesCm).some((v) => v != null) && !e.notes.trim();

/** Oldest first. */
export async function bodyEntries(): Promise<BodyEntry[]> {
  return db.body.orderBy('date').toArray();
}

export type BodyPatch = Partial<Pick<BodyEntry, 'weightKg' | 'bodyFat' | 'sizesCm' | 'notes'>>;

/**
 * Save the values for a day. An existing entry that day is updated: only the fields
 * given change, so a quick weigh in keeps measurements logged earlier that day.
 * A day left with nothing in it is deleted. The newest weight also becomes the
 * profile bodyweight that the strength score uses.
 */
export async function saveBody(date: string, patch: BodyPatch): Promise<BodyEntry | null> {
  const existing = await db.body.where('date').equals(date).first();
  const now = nowIso();
  const next: BodyEntry = {
    id: existing?.id ?? newId(),
    date,
    weightKg: existing?.weightKg ?? null,
    bodyFat: existing?.bodyFat ?? null,
    sizesCm: { ...(existing?.sizesCm ?? {}) },
    notes: existing?.notes ?? '',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  if ('weightKg' in patch) next.weightKg = patch.weightKg ?? null;
  if ('bodyFat' in patch) next.bodyFat = patch.bodyFat ?? null;
  if ('notes' in patch) next.notes = patch.notes ?? '';
  if (patch.sizesCm)
    for (const [k, v] of Object.entries(patch.sizesCm) as [Measure, number | undefined][]) {
      if (v == null) delete next.sizesCm[k];
      else next.sizesCm[k] = v;
    }
  if (isEmptyEntry(next)) {
    if (existing) await db.body.delete(existing.id);
    await syncProfileWeight();
    return null;
  }
  await db.body.put(next);
  await syncProfileWeight();
  return next;
}

export async function deleteBody(id: string) {
  await db.body.delete(id);
  await syncProfileWeight();
}

/** Keep the strength score's bodyweight in step with the newest logged weight. */
export async function syncProfileWeight() {
  const all = await db.body.orderBy('date').reverse().toArray();
  const latest = all.find((e) => e.weightKg != null);
  if (!latest) return;
  const s = await getSettings();
  const profile = s.profile ?? { sex: null, birthYear: null, bodyweightKg: null };
  if (profile.bodyweightKg != null && Math.abs(profile.bodyweightKg - latest.weightKg!) < 0.001) return;
  await saveSettings({ profile: { ...profile, bodyweightKg: latest.weightKg } });
}

/** The latest value logged for each field, for prefilling the next entry. */
export function lastValues(entries: BodyEntry[], before?: string) {
  const out: { weightKg: number | null; bodyFat: number | null; sizesCm: Partial<Record<Measure, number>> } = { weightKg: null, bodyFat: null, sizesCm: {} };
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (before && e.date >= before) continue;
    if (out.weightKg == null && e.weightKg != null) out.weightKg = e.weightKg;
    if (out.bodyFat == null && e.bodyFat != null) out.bodyFat = e.bodyFat;
    for (const m of MEASURES) if (out.sizesCm[m.key] == null && e.sizesCm[m.key] != null) out.sizesCm[m.key] = e.sizesCm[m.key];
  }
  return out;
}

export interface Point {
  t: number;
  v: number;
}

/** Points for one metric, oldest first. */
export function series(entries: BodyEntry[], m: BodyMetric): Point[] {
  const pts: Point[] = [];
  for (const e of entries) {
    const v = metricValue(e, m);
    if (v != null) pts.push({ t: dayTime(e.date), v });
  }
  return pts.sort((a, b) => a.t - b.t);
}

/**
 * Average of the points in the 7 days ending at each point. Daily weight swings
 * 1 to 2 kg with water and food, so the average shows the real trend better.
 */
export function rollingAverage(pts: Point[], days = 7): Point[] {
  const span = days * 86400000;
  let start = 0;
  let sum = 0;
  return pts.map((p, i) => {
    sum += p.v;
    while (pts[start].t <= p.t - span) sum -= pts[start++].v;
    return { t: p.t, v: sum / (i - start + 1) };
  });
}

/**
 * Change over the last `days`: newest 7 day average minus the 7 day average at the
 * start of the window (the last point on or before it, or the first point after).
 * Null with fewer than 2 points in reach.
 */
export function changeOver(pts: Point[], days: number): number | null {
  if (pts.length < 2) return null;
  const avg = rollingAverage(pts);
  const end = avg[avg.length - 1];
  const from = end.t - days * 86400000;
  let startIdx = -1;
  for (let i = 0; i < avg.length; i++) if (avg[i].t <= from) startIdx = i;
  if (startIdx < 0) startIdx = 0;
  if (startIdx === avg.length - 1) return null;
  return end.v - avg[startIdx].v;
}

/** Which metrics have data, in display order, for the chart picker. */
export function metricsWithData(entries: BodyEntry[]): BodyMetric[] {
  const all: BodyMetric[] = ['weight', 'bodyFat', ...MEASURES.map((m) => m.key)];
  return all.filter((m) => entries.some((e) => metricValue(e, m) != null));
}

export const metricLabel = (m: BodyMetric) => (m === 'weight' ? 'Weight' : m === 'bodyFat' ? 'Body fat' : MEASURES.find((x) => x.key === m)!.label);

/** Value in display units (lb or kg, in or cm, percent). */
export function displayMetric(m: BodyMetric, v: number | null, u: Unit): number | null {
  if (v == null) return null;
  if (m === 'weight') return Math.round((u === 'kg' ? v : v / 0.45359237) * 10) / 10;
  if (m === 'bodyFat') return Math.round(v * 10) / 10;
  return cmToDisplay(v, u);
}

export const metricUnit = (m: BodyMetric, u: Unit) => (m === 'weight' ? u : m === 'bodyFat' ? '%' : lengthUnit(u));

/** Flat CSV of the body log, for spreadsheets. Both unit systems. */
export function bodyToCsv(entries: BodyEntry[]): string {
  const head = ['date', 'weight_kg', 'weight_lb', 'body_fat_pct', ...MEASURES.flatMap((m) => [`${m.key}_cm`, `${m.key}_in`]), 'notes'];
  const r1 = (n: number | null | undefined) => (n == null ? '' : String(Math.round(n * 10) / 10));
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows = entries.map((e) => [
    e.date,
    r1(e.weightKg),
    r1(e.weightKg == null ? null : e.weightKg / 0.45359237),
    r1(e.bodyFat),
    ...MEASURES.flatMap((m) => [r1(e.sizesCm[m.key]), r1(e.sizesCm[m.key] == null ? null : e.sizesCm[m.key]! / CM_PER_IN)]),
    esc(e.notes)
  ]);
  return [head, ...rows].map((r) => r.join(',')).join('\n');
}

/**
 * Bodyweight on a given day for strength against bodyweight (2.35): the last weigh in
 * on or before it within 30 days, else the first one up to 14 days after. Null if none.
 * `pts` oldest first, as series() gives them.
 */
export function weightAt(pts: Point[], t: number): number | null {
  const DAY = 86_400_000;
  let before: Point | undefined;
  for (const p of pts) {
    if (p.t <= t + DAY / 2) before = p;
    else break;
  }
  if (before && t - before.t <= 30 * DAY) return before.v;
  const after = pts.find((p) => p.t > t + DAY / 2);
  if (after && after.t - t <= 14 * DAY) return after.v;
  return null;
}
