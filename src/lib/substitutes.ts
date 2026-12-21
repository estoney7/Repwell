// Exercise substitutions (v2.26): when a machine or bench is taken, suggest other
// exercises for the same muscles. Suggestions only; nothing here changes records,
// 1RM or volume. The ranking is Repwell's own rule of thumb, written out below.

import type { Exercise } from './types';
import { patternOf, RELATED } from './movement';

/** Movement words used to find exercises that move the same way (press for press, row for row). */
const MOVES = [
  'squat', 'lunge', 'split squat', 'step up', 'leg press', 'hack', 'deadlift', 'romanian', 'good morning', 'hip thrust', 'glute bridge',
  'bench press', 'press', 'push up', 'pushup', 'dip', 'fly', 'flye', 'crossover', 'pullover',
  'row', 'pulldown', 'pull up', 'pullup', 'chin up', 'chinup', 'shrug', 'face pull',
  'raise', 'curl', 'extension', 'kickback', 'skullcrusher', 'pushdown',
  'abductor', 'adductor', 'calf', 'crunch', 'plank', 'rollout'
];

/** Library categories that are not weight training, left out unless the exercise itself is one. */
const NOT_LIFTING = new Set(['stretching', 'plyometrics', 'cardio', 'olympic weightlifting', 'strongman']);
/** Equipment that rarely stands in for a gym lift. */
const ODD_GEAR = new Set(['foam roll', 'exercise ball', 'medicine ball']);

/** Staples found in most gyms, ranked ahead of library variations nobody does. */
const STAPLES = new Set(
  [
    'Dumbbell_Bench_Press', 'Incline_Dumbbell_Press', 'Cable_Crossover', 'Pushups', 'Dips_-_Chest_Version', 'Hack_Squat', 'Leg_Press', 'Goblet_Squat',
    'Dumbbell_Lunges', 'Split_Squat_with_Dumbbells', 'Romanian_Deadlift', 'Lying_Leg_Curls', 'Seated_Leg_Curl', 'Leg_Extensions', 'Dumbbell_Shoulder_Press',
    'Machine_Shoulder_Military_Press', 'Side_Lateral_Raise', 'Face_Pull', 'Wide-Grip_Lat_Pulldown', 'Seated_Cable_Rows', 'One-Arm_Dumbbell_Row',
    'Bent_Over_Barbell_Row', 'T-Bar_Row_with_Handle', 'Pullups', 'Chin-Up', 'Barbell_Curl', 'Dumbbell_Bicep_Curl', 'Hammer_Curls', 'Preacher_Curl',
    'Triceps_Pushdown', 'Triceps_Pushdown_-_Rope_Attachment', 'Cable_Rope_Overhead_Triceps_Extension', 'EZ-Bar_Skullcrusher', 'Standing_Calf_Raises',
    'Seated_Calf_Raise', 'Barbell_Hip_Thrust', 'Barbell_Glute_Bridge', 'Leverage_Chest_Press', 'Machine_Bench_Press', 'Butterfly', 'Dumbbell_Flyes',
    'Thigh_Adductor', 'Thigh_Abductor', 'Cable_Hip_Adduction', 'Barbell_Squat', 'Barbell_Bench_Press_-_Medium_Grip', 'Barbell_Deadlift',
    'Standing_Military_Press', 'Incline_Cable_Flye', 'Smith_Machine_Squat', 'Leverage_Iso_Row', 'Leverage_High_Row', 'Reverse_Flyes',
    'Cable_Seated_Lateral_Raise', 'Dumbbell_Squat', 'Stiff-Legged_Dumbbell_Deadlift', 'Close-Grip_Front_Lat_Pulldown', 'Leverage_Shoulder_Press',
    'Dumbbell_Shrug', 'Barbell_Shrug', 'Cable_Crunch', 'Hanging_Leg_Raise', 'Plank', 'Dips_-_Triceps_Version', 'Close-Grip_Barbell_Bench_Press',
    'Incline_Dumbbell_Curl', 'Cable_Hammer_Curls_-_Rope_Attachment', 'Standing_Biceps_Cable_Curl', 'Lying_Triceps_Press', 'Hyperextensions_Back_Extensions',
    'Good_Morning', 'Glute_Ham_Raise', 'Incline_Barbell_Bench_Press', 'Decline_Dumbbell_Bench_Press', 'Cable_Lateral_Raise', 'Arnold_Dumbbell_Press'
  ].map((x) => `lib:${x}`)
);
/** Everyday gym gear first; kettlebells and bands rarely stand in for a lift. */
const GEAR_POINTS: Record<string, number> = { dumbbell: 6, cable: 6, machine: 5, barbell: 5, 'e-z curl bar': 3, 'body only': 2, kettlebells: -6, bands: -8 };
/** Words that mark a niche or awkward variation. */
const NICHE = /\b(jump|pistol|seesaw|renegade|rocky|chair|floor|alternating|bands?|behind the neck|smith|kneeling|on knees|bosu|partner|sled)\b/i;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Movement words found in a name, longest first so "leg press" wins over "press". */
export function movesIn(name: string): string[] {
  const n = ` ${norm(name)} `;
  const found: string[] = [];
  for (const m of [...MOVES].sort((a, b) => b.length - a.length)) {
    if (n.includes(` ${m}`) && !found.some((f) => f.includes(m))) found.push(m);
  }
  return found;
}

/** A custom exercise with no muscles of its own borrows them from its library match. */
export function musclesOf(ex: Exercise, byId: Map<string, Exercise>): { primary: string[]; secondary: string[]; equipment: string } {
  const base = ex.baseId ? byId.get(ex.baseId) : undefined;
  return {
    primary: ex.primaryMuscles.length ? ex.primaryMuscles : base?.primaryMuscles ?? [],
    secondary: ex.secondaryMuscles.length ? ex.secondaryMuscles : base?.secondaryMuscles ?? [],
    equipment: ex.equipment || base?.equipment || 'other'
  };
}

export interface Substitute {
  exercise: Exercise;
  score: number;
  /** Short reasons shown under the name, e.g. "Same muscles", "Done 12 times". */
  reasons: string[];
}

export interface SubstituteOptions {
  /** How many times each exercise has been done, from history. */
  doneCount?: Map<string, number>;
  /** Equipment at the active gym; empty or missing means anything goes. */
  gymEquipment?: string[];
  /** Exercises already in the workout, left out. */
  exclude?: Set<string>;
  /** Only this equipment, e.g. "dumbbell". */
  equipment?: string;
  limit?: number;
}

/**
 * Ranks alternatives for an exercise. Every suggestion shares the main muscle.
 * Points: same main and secondary muscles, the same movement (a press for a press),
 * done before (the more often the better), different equipment from the busy one,
 * and plain, common gear. Library oddities such as stretches are left out.
 */
export function suggestSubstitutes(target: Exercise, all: Exercise[], byId: Map<string, Exercise>, opts: SubstituteOptions = {}): Substitute[] {
  const t = musclesOf(target, byId);
  const main = t.primary[0];
  // v2.39: the movement counts as well as the muscle. "Shoulders" covers a press, a front raise
  // and a reverse fly alike, so a reverse fly now gets rear delt moves first.
  const tPat = patternOf(target.name) ?? (target.baseId ? patternOf(byId.get(target.baseId)?.name ?? '') : null);
  const related = new Set(tPat ? RELATED[tPat] ?? [] : []);
  if (!main && !tPat) return [];
  const tMoves = movesIn(target.name);
  const tName = norm(target.name);
  const gym = opts.gymEquipment?.length ? new Set(opts.gymEquipment) : null;
  const sameBase = (e: Exercise) => (target.baseId && (e.id === target.baseId || e.baseId === target.baseId)) || e.baseId === target.id;
  const out: (Substitute & { tier: number })[] = [];
  for (const e of all) {
    if (e.id === target.id || e.archived || e.aliasOf || opts.exclude?.has(e.id)) continue;
    const m = musclesOf(e, byId);
    const ePat = patternOf(e.name) ?? (e.baseId ? patternOf(byId.get(e.baseId)?.name ?? '') : null);
    const samePat = !!tPat && ePat === tPat;
    const relPat = !!tPat && !!ePat && related.has(ePat);
    if (!(main && m.primary.includes(main)) && !samePat) continue;
    if (NOT_LIFTING.has(e.category) && !NOT_LIFTING.has(target.category)) continue;
    if (ODD_GEAR.has(m.equipment) && m.equipment !== t.equipment) continue;
    if (opts.equipment && m.equipment !== opts.equipment) continue;
    if (gym && e.source !== 'custom' && !gym.has(m.equipment)) continue;
    // The same exercise written another way is not an alternative to itself.
    if (norm(e.name) === tName || sameBase(e)) continue;

    const reasons: string[] = [];
    let score = 20;
    const samePrimary = m.primary.length === t.primary.length && m.primary.every((x) => t.primary.includes(x));
    if (samePrimary) score += 15;
    const shared = m.secondary.filter((x) => t.secondary.includes(x) || t.primary.includes(x)).length;
    score += Math.min(3, shared) * 4;
    // 0 same movement, 1 close movement, 2 movement unknown, 3 a different movement.
    let tier = 2;
    if (tPat) {
      if (samePat) {
        tier = 0;
        score += 60;
        reasons.push('Same movement');
      } else if (relPat) {
        tier = 1;
        score += 15;
        reasons.push('Similar movement');
      } else if (ePat) {
        tier = 3;
        score -= 45;
      } else score -= 10;
    }
    if (tier >= 2) {
      if (samePrimary && shared >= Math.min(2, t.secondary.length)) reasons.push('Same muscles');
      else reasons.push(`Works ${main}`);
    }
    const eMoves = movesIn(e.name);
    const sameWord = tMoves.some((x) => eMoves.includes(x) || eMoves.some((y) => y.includes(x) || x.includes(y)));
    if (!tPat && sameWord) {
      score += 30;
      reasons.push('Same movement');
    } else if (samePat && sameWord) score += 12; // a pushdown for a pushdown before a press
    const done = opts.doneCount?.get(e.id) ?? 0;
    if (done > 0) {
      score += 25 + Math.min(done, 20);
      reasons.push(`Done ${done === 1 ? 'once' : `${done} times`}`);
    }
    if (m.equipment !== t.equipment) score += 8;
    if (m.equipment === 'other') score -= 15;
    score += GEAR_POINTS[m.equipment] ?? 0;
    if (STAPLES.has(e.id) || (e.baseId && STAPLES.has(e.baseId))) score += 12;
    if (NICHE.test(e.name)) score -= 8;
    if (e.category === 'powerlifting' && target.category !== 'powerlifting') score -= 5;
    // Long library names are usually niche variations.
    score -= Math.max(0, e.name.length - 28) * 0.4;
    out.push({ exercise: e, score, reasons, tier });
  }
  out.sort((a, b) => a.tier - b.tier || b.score - a.score || a.exercise.name.localeCompare(b.exercise.name));
  // With enough moves of the same kind, a press is no stand in for a fly: leave the rest out.
  const close = out.filter((x) => x.tier <= 1).length;
  const kept = close >= 4 ? out.filter((x) => x.tier <= 1) : out.filter((x) => x.tier <= 2 || close + out.filter((y) => y.tier === 2).length < 4);
  return kept.slice(0, opts.limit ?? 12).map(({ tier: _tier, ...s }) => s);
}

/** Equipment types present in a list of suggestions, most common first, for filter chips. */
export function equipmentChips(list: Substitute[], byId: Map<string, Exercise>): string[] {
  const n = new Map<string, number>();
  for (const s of list) {
    const eq = musclesOf(s.exercise, byId).equipment;
    n.set(eq, (n.get(eq) ?? 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
}
