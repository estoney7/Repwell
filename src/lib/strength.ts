import { epley1RM, isWorkingSet } from './calc';
import type { Profile, Workout } from './types';

/**
 * Repwell strength score. Method, in short:
 *  1. For each movement pattern, take the best estimated 1RM (Epley) from working
 *     sets of 1 to 10 reps in the last 90 days, converted to its main lift.
 *  2. Divide by bodyweight, then scale for body size (strength grows with about the
 *     2/3 power of bodyweight, so the ratio is multiplied by (bodyweight / reference)^(1/3)).
 *  3. Compare with the median drug tested, unequipped powerlifter of the same sex and age:
 *     score = 100 x your scaled ratio / median ratio.
 * Squat, bench and deadlift medians come from van den Hoek et al. (2024), J Sci Med Sport
 * 27(10):734-742, CC BY 4.0, Tables 3 and 4 (18 to 35 years). Age is applied using the
 * same paper's 90th percentile by age band. Overhead press, row and pull-up standards are
 * Repwell's own estimates derived from the bench press, and are less certain.
 */

export type Pattern = 'squat' | 'hinge' | 'hpush' | 'vpush' | 'hpull' | 'vpull';
export const PATTERNS: Pattern[] = ['squat', 'hinge', 'hpush', 'vpush', 'hpull', 'vpull'];
export const PATTERN_LABEL: Record<Pattern, string> = {
  squat: 'Squat',
  hinge: 'Hinge',
  hpush: 'Horizontal push',
  vpush: 'Overhead push',
  hpull: 'Row',
  vpull: 'Pull-up'
};
export const PATTERN_MAIN: Record<Pattern, string> = {
  squat: 'back squat',
  hinge: 'deadlift',
  hpush: 'bench press',
  vpush: 'overhead press',
  hpull: 'barbell row',
  vpull: 'pull-up (bodyweight plus added load)'
};

interface Rule {
  re: RegExp;
  pattern: Pattern;
  /** Multiply this exercise's 1RM by factor to get the main lift equivalent. */
  factor: number;
  /** Load is bodyweight plus the logged weight. */
  bodyweight?: boolean;
}

const EXCLUDE = /jump|speed|band|chain|calf|shrug|upright|rear.?delt|curl|tricep|kneeling|plate mover|pistol|jerk|split|lunge|goblet|dumbbell|\bdb\b|cable|machine|smith|leverage|leg press|one.?arm|single|one leg|board|pin|partial|bodyweight squat|chair|clean|snatch|overhead squat|zercher|landmine|kettlebell|decline|guillotine|lying|seated cable/i;

const RULES: Rule[] = [
  { re: /front (barbell )?squat/i, pattern: 'squat', factor: 1 / 0.85 },
  { re: /pause squat/i, pattern: 'squat', factor: 1.1 },
  { re: /^(barbell )?(full |back |box |high bar |low bar )?squat( to a bench)?$|barbell (full )?squat|^box squat$/i, pattern: 'squat', factor: 1 },
  { re: /romanian|stiff.?leg/i, pattern: 'hinge', factor: 1 / 0.75 },
  { re: /deficit deadlift/i, pattern: 'hinge', factor: 1.05 },
  { re: /(barbell |sumo |conventional |trap bar )?deadlift$/i, pattern: 'hinge', factor: 1 },
  { re: /incline.*(barbell|bench) press|incline barbell press|barbell incline/i, pattern: 'hpush', factor: 1 / 0.83 },
  { re: /close.?grip.*bench/i, pattern: 'hpush', factor: 1 / 0.9 },
  { re: /^(barbell )?bench press( - (medium grip|powerlifting))?$|barbell bench press/i, pattern: 'hpush', factor: 1 },
  { re: /military press|overhead press|barbell shoulder press|^ohp$|push press/i, pattern: 'vpush', factor: 1 },
  { re: /pendlay|bent.?over.*barbell row|barbell.*bent.?over row|bent.?over row|reverse grip bent.?over|barbell row|deficit barbell row|t.?bar row/i, pattern: 'hpull', factor: 1 },
  { re: /chin.?up/i, pattern: 'vpull', factor: 0.95, bodyweight: true },
  { re: /pull.?ups?$|pullups/i, pattern: 'vpull', factor: 1, bodyweight: true }
];

export function patternFor(name: string): Rule | undefined {
  const n = name.trim();
  // Chin-ups and pull-ups are body only, so check them before the exclusion list.
  const bw = RULES.filter((r) => r.bodyweight).find((r) => r.re.test(n));
  if (bw) return /assist|band|negative|kipping|jump/i.test(n) ? undefined : bw;
  if (EXCLUDE.test(n)) return undefined;
  return RULES.find((r) => !r.bodyweight && r.re.test(n));
}

type Sex = 'male' | 'female';
// Medians, 18 to 35 years, kg lifted per kg bodyweight (Tables 3 and 4).
const MEDIAN: Record<Sex, { squat: number; bench: number; deadlift: number }> = {
  male: { squat: 2.28, bench: 1.56, deadlift: 2.63 },
  female: { squat: 1.72, bench: 0.96, deadlift: 2.06 }
};
// 90th percentile by age band, used only for the shape of the age curve.
const AGE_MID = [15, 26.5, 47.5, 69.5, 85];
const P90: Record<Sex, { squat: number[]; bench: number[]; deadlift: number[] }> = {
  male: { squat: [2.5, 2.83, 2.58, 2.16, 1.72], bench: [1.63, 1.96, 1.92, 1.6, 1.31], deadlift: [2.9, 3.25, 2.98, 2.64, 2.3] },
  female: { squat: [1.95, 2.26, 2.05, 1.65, 1.01], bench: [1.14, 1.35, 1.28, 1.04, 0.92], deadlift: [2.3, 2.66, 2.51, 2.19, 1.68] }
};
const REF_BW: Record<Sex, number> = { male: 83, female: 63 };
// Repwell estimates, as a multiple of the bench press median.
const DERIVED = { vpush: 0.65, hpull: 0.8, vpull: 1.25 };

function ageFactor(sex: Sex, lift: 'squat' | 'bench' | 'deadlift', age: number) {
  const v = P90[sex][lift];
  const peak = v[1];
  if (age >= 18 && age <= 35) return 1;
  const a = Math.min(Math.max(age, AGE_MID[0]), AGE_MID[4]);
  let i = 0;
  while (i < AGE_MID.length - 2 && a > AGE_MID[i + 1]) i++;
  // Hold the peak value across the whole 18 to 35 band.
  const x0 = AGE_MID[i] === 26.5 ? 35 : AGE_MID[i];
  const x1 = AGE_MID[i + 1] === 26.5 ? 18 : AGE_MID[i + 1];
  const t = Math.min(1, Math.max(0, (a - x0) / (x1 - x0)));
  return (v[i] + (v[i + 1] - v[i]) * t) / peak;
}

/** The median competitor's ratio for a pattern, at this sex and age. */
export function standardRatio(p: Pattern, sex: Sex, age: number): number {
  const m = MEDIAN[sex];
  switch (p) {
    case 'squat':
      return m.squat * ageFactor(sex, 'squat', age);
    case 'hinge':
      return m.deadlift * ageFactor(sex, 'deadlift', age);
    case 'hpush':
      return m.bench * ageFactor(sex, 'bench', age);
    case 'vpush':
      return m.bench * DERIVED.vpush * ageFactor(sex, 'bench', age);
    case 'hpull':
      return m.bench * DERIVED.hpull * ageFactor(sex, 'deadlift', age);
    case 'vpull':
      return m.bench * DERIVED.vpull * ageFactor(sex, 'deadlift', age);
  }
}

export const TIERS = [
  { name: 'Beginner', min: 0 },
  { name: 'Novice', min: 35 },
  { name: 'Intermediate', min: 55 },
  { name: 'Advanced', min: 75 },
  { name: 'Elite', min: 95 }
] as const;
export type TierName = (typeof TIERS)[number]['name'];
export function tierFor(score: number): TierName {
  return [...TIERS].reverse().find((t) => score >= t.min)!.name;
}

export interface PatternResult {
  pattern: Pattern;
  score: number;
  tier: TierName;
  /** Main lift equivalent 1RM, kg. */
  e1rmKg: number;
  exerciseId: string;
  weightKg: number | null;
  reps: number;
  date: string;
}

export interface StrengthResult {
  patterns: PatternResult[];
  missing: Pattern[];
  score: number | null;
  tier: TierName | null;
  balance: number | null;
  lagging: Pattern[];
}

export const WINDOW_DAYS = 90;
export const MAX_REPS = 10;
export const MIN_PATTERNS_FOR_BALANCE = 3;

export function ageOn(profile: Profile, at: Date) {
  return profile.birthYear ? at.getFullYear() - profile.birthYear : 30;
}

export function profileReady(p: Profile | undefined): p is Profile & { sex: Sex; bodyweightKg: number } {
  return !!p && (p.sex === 'male' || p.sex === 'female') && !!p.bodyweightKg && p.bodyweightKg > 20;
}

export function strengthScore(
  workouts: Workout[],
  nameOf: (exerciseId: string) => string | undefined,
  profile: Profile,
  at = new Date()
): StrengthResult | null {
  if (!profileReady(profile)) return null;
  const sex = profile.sex as Sex;
  const bw = profile.bodyweightKg!;
  const age = ageOn(profile, at);
  const from = new Date(at.getTime() - WINDOW_DAYS * 86400000).toISOString();
  const to = at.toISOString();
  const best = new Map<Pattern, PatternResult>();
  const rules = new Map<string, Rule | undefined>();
  for (const w of workouts) {
    if (!w.endedAt || w.startedAt < from || w.startedAt > to) continue;
    for (const e of w.entries) {
      if (!rules.has(e.exerciseId)) {
        const n = nameOf(e.exerciseId);
        rules.set(e.exerciseId, n ? patternFor(n) : undefined);
      }
      const rule = rules.get(e.exerciseId);
      if (!rule) continue;
      for (const s of e.sets) {
        if (!isWorkingSet(s) || (s.reps ?? 0) > MAX_REPS) continue;
        // Pull-ups take bodyweight plus added weight. A logged weight near bodyweight
        // or more is taken as the total, since some people log it that way.
        const added = s.weightKg ?? 0;
        const load = rule.bodyweight ? (added >= bw * 0.75 ? added : bw + added) : s.weightKg;
        const e1 = epley1RM(load, s.reps);
        if (!e1) continue;
        const eq = e1 * rule.factor;
        const prev = best.get(rule.pattern);
        if (!prev || eq > prev.e1rmKg) best.set(rule.pattern, { pattern: rule.pattern, score: 0, tier: 'Beginner', e1rmKg: eq, exerciseId: e.exerciseId, weightKg: s.weightKg, reps: s.reps!, date: w.startedAt });
      }
    }
  }
  const sizeScale = Math.cbrt(bw / REF_BW[sex]);
  const patterns = PATTERNS.filter((p) => best.has(p)).map((p) => {
    const r = best.get(p)!;
    const score = Math.min(150, Math.round((100 * (r.e1rmKg / bw) * sizeScale) / standardRatio(p, sex, age)));
    return { ...r, score, tier: tierFor(score) };
  });
  const missing = PATTERNS.filter((p) => !best.has(p));
  if (!patterns.length) return { patterns, missing, score: null, tier: null, balance: null, lagging: [] };
  const mean = patterns.reduce((n, p) => n + p.score, 0) / patterns.length;
  const score = Math.round(mean);
  let balance: number | null = null;
  let lagging: Pattern[] = [];
  if (patterns.length >= MIN_PATTERNS_FOR_BALANCE && mean > 0) {
    const mad = patterns.reduce((n, p) => n + Math.abs(p.score - mean), 0) / patterns.length;
    balance = Math.max(0, Math.round(100 * (1 - mad / mean)));
    lagging = patterns.filter((p) => p.score < mean * 0.85).sort((a, b) => a.score - b.score).map((p) => p.pattern);
  }
  return { patterns, missing, score, tier: tierFor(score), balance, lagging };
}

export function balanceLabel(b: number): string {
  return b >= 90 ? 'Even' : b >= 80 ? 'Mostly even' : b >= 70 ? 'Uneven' : 'Lopsided';
}
