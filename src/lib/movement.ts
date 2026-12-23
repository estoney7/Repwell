// Movement patterns (v2.39): what an exercise does, read from its name. The library only
// says "shoulders" for a shoulder press, a front raise and a reverse fly alike, so swaps
// and program swap options are matched on the movement as well as the muscle.
// Suggestions only; nothing here changes records, 1RM or volume.

import type { Exercise } from './types';

export type Pattern =
  | 'forearm' | 'rear-delt' | 'leg-curl' | 'leg-extension' | 'calf' | 'abduction' | 'adduction' | 'hip-thrust'
  | 'triceps' | 'curl' | 'shrug' | 'vertical-pull' | 'lateral-raise' | 'front-raise' | 'overhead-press'
  | 'chest-fly' | 'chest-press' | 'row' | 'hinge' | 'lunge' | 'squat' | 'core';

/** Plain words for each pattern, used in the swap sheet ("These train the rear delts"). */
export const PATTERN_LABEL: Record<Pattern, string> = {
  forearm: 'forearms', 'rear-delt': 'rear delts', 'leg-curl': 'hamstring curls', 'leg-extension': 'leg extensions', calf: 'calves',
  abduction: 'outer hips', adduction: 'inner thighs', 'hip-thrust': 'glute bridges and thrusts', triceps: 'triceps', curl: 'biceps curls',
  shrug: 'shrugs', 'vertical-pull': 'pulldowns and pull ups', 'lateral-raise': 'side delts', 'front-raise': 'front raises',
  'overhead-press': 'overhead presses', 'chest-fly': 'chest flys', 'chest-press': 'chest presses', row: 'rows', hinge: 'hip hinges',
  lunge: 'lunges and split squats', squat: 'squats and leg presses', core: 'abs'
};

/** Checked in order; the first that fits wins, so "reverse fly" is a rear delt move, not a chest fly. */
const RULES: [Pattern, RegExp][] = [
  ['forearm', / wrist /],
  ['rear-delt', / (reverse( \w+){0,2} fly|rear delt|rear( \w+)? fly|rear lateral|face pull|bent over( \w+){0,3} lateral|reverse pec deck|pec deck rear) /],
  ['leg-curl', / (leg curl|hamstring curl|nordic|glute ham|lying curl) /],
  ['leg-extension', / leg extension /],
  ['calf', / calf /],
  ['abduction', / (abduct\w*|lateral walk|side lying leg raise|fire hydrant|clam\w*) /],
  ['adduction', / (adduct\w*|cossack) /],
  ['hip-thrust', / (hip thrust|glute bridge|hip bridge|pull through|(glute|one leg)( \w+)? kickback|donkey kick\w*|hip extension) /],
  ['triceps', / (close grip( \w+)? (bench|press)|jm press|skullcrusher|tricep\w*|pushdown|press down|kickback|tate press|z twist|overhead( \w+)? extension|french press|bench dip) /],
  ['curl', / curl /],
  ['shrug', / shrug /],
  ['vertical-pull', / (pulldown|pull down|pull up|chin up|muscle up) /],
  ['lateral-raise', / (lateral|side raise|y raise|upright( \w+)? row|lu raise) /],
  ['front-raise', / front( \w+){0,2} raise /],
  ['overhead-press', / (shoulder press|military press|overhead press|arnold|push press|landmine press|bradford|rocky|z press|behind neck) /],
  ['chest-fly', / (fly|crossover|pec deck|butterfly) /],
  ['hinge', / (deadlift|romanian|good morning|rack pull|hyperextension|back extension|stiff leg) /],
  ['lunge', / (lunge|split squat|step up|bulgarian) /],
  ['squat', / (squat|leg press|hack) /],
  ['chest-press', / (bench press|chest press|bench|floor press|push up|dip|guillotine|incline( \w+)? press|decline( \w+)? press|machine press|flat press|svend) /],
  ['row', / row /],
  ['core', / (crunch|plank|rollout|sit up|leg raise|knee raise|ab wheel|russian twist|woodchop\w*|v up) /]
];

/** Close enough to stand in when the same movement is short of options. */
export const RELATED: Partial<Record<Pattern, Pattern[]>> = {
  'rear-delt': ['row'],
  'lateral-raise': ['rear-delt', 'front-raise'],
  'front-raise': ['overhead-press', 'lateral-raise'],
  'overhead-press': ['front-raise', 'lateral-raise'],
  'chest-fly': ['chest-press'],
  'chest-press': ['chest-fly'],
  row: ['vertical-pull', 'rear-delt'],
  'vertical-pull': ['row'],
  hinge: ['leg-curl', 'hip-thrust'],
  'leg-curl': ['hinge'],
  'hip-thrust': ['hinge', 'abduction'],
  squat: ['lunge'],
  'leg-extension': ['squat', 'lunge'],
  lunge: ['squat'],
  abduction: ['hip-thrust'],
  adduction: ['lunge']
};

const WORDS: Record<string, string> = {
  db: 'dumbbell', dbs: 'dumbbell', bb: 'barbell', kb: 'kettlebell', ohp: 'overhead press', rdl: 'romanian deadlift', sldl: 'stiff leg deadlift',
  facepull: 'face pull', facepulls: 'face pull', pullup: 'pull up', pullups: 'pull up', chinup: 'chin up', chinups: 'chin up',
  pushup: 'push up', pushups: 'push up', pulldowns: 'pulldown', flye: 'fly', flyes: 'fly', flies: 'fly', fly: 'fly', dec: 'deck',
  bicep: 'biceps', tricep: 'triceps', biceps: 'biceps', triceps: 'triceps', ups: 'up', delts: 'delt', delt: 'delt', skullcrushers: 'skullcrusher', crushers: 'crusher', ez: 'ez',
  hyperextensions: 'hyperextension', curls: 'curl', presses: 'press', crunches: 'crunch', lunges: 'lunge', raises: 'raise', rows: 'row',
  legged: 'leg', butterfly: 'pec deck', dumbbells: 'dumbbell', cables: 'cable', machines: 'machine', bands: 'band', leverage: 'machine', hammerstrength: 'machine'
};
/** Phrases that name the same thing two ways. */
const PHRASES: [RegExp, string][] = [
  [/ skull crusher /g, ' skullcrusher '],
  [/ rear delt fly /g, ' reverse fly '],
  [/ bent over (dumbbell )?lateral raise /g, ' bent over $1rear delt raise '],
  [/ (pec deck|machine) fly /g, ' pec deck '],
  [/ (military|shoulder) press /g, ' overhead press '],
  [/ back extension /g, ' hyperextension '],
  [/ bench $/g, ' bench press '],
  [/ hammer strength /g, ' machine '],
  [/ (stiff legged|straight leg) /g, ' stiff leg '],
  [/ single (arm|leg) /g, ' one $1 '],
  [/ (lat )?pull down /g, ' pulldown ']
];

/** Lower case words with plurals, abbreviations and spellings evened out: "DB Chest Flies" -> "dumbbell chest fly". */
export function moveKey(name: string): string {
  let s = ` ${name.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]+/g, ' ')} `;
  s = ` ${s
    .trim()
    .split(' ')
    .map((w) => WORDS[w] ?? (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') ? w.slice(0, -1) : w))
    .join(' ')} `;
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  return s.replace(/\b(the|with|a|an|to|of|and|on)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The movement an exercise name describes, or null when the name does not say. */
export function patternOf(name: string): Pattern | null {
  const k = ` ${moveKey(name)} `;
  for (const [p, re] of RULES) if (re.test(k)) return p;
  return null;
}

const EQUIP_WORD: Record<string, string> = { dumbbell: 'dumbbell', barbell: 'barbell', cable: 'cable', machine: 'machine', kettlebell: 'kettlebells', band: 'bands', ez: 'e-z curl bar' };
/** Words that change the exercise; a match that adds one the program did not say counts against it. */
const VARIATION = new Set(['incline', 'decline', 'reverse', 'one', 'wide', 'close', 'kneeling', 'lying', 'seated', 'standing', 'jump', 'behind', 'neck', 'partial', 'band', 'kettlebell', 'alternate', 'alternating', 'twisting', 'sled', 'floor', 'ball', 'deficit', 'pause', 'preacher', 'spider', 'concentration', 'hammer', 'guillotine', 'smith', 'assisted']);
/** Missing one of these changes the exercise outright. */
const KEY_VARIATION = new Set(['guillotine', 'reverse', 'incline', 'decline', 'one', 'wide', 'close', 'hammer', 'preacher', 'spider', 'assisted']);

/** A program swap that names gear rather than an exercise, e.g. "Cables, DBs or machine (many variations)". */
export function gearOnly(raw: string): string | null {
  const k = moveKey(raw).split(' ');
  return k.length === 1 && EQUIP_WORD[k[0]] ? EQUIP_WORD[k[0]] : null;
}

/** "Seated" under a standing calf raise means "Seated Calf Raise": fill in the rest from the exercise being swapped. */
export function fillOut(raw: string, target: Exercise): string {
  const k = moveKey(raw);
  if (patternOf(raw) || k.split(' ').length > 1 || !patternOf(target.name)) return raw;
  const core = target.name.replace(/^((standing|seated|lying|machine|smith|dumbbell|barbell|cable|single[- ]leg|single[- ]arm|one[- ]arm|incline|decline)\s+)+/i, '');
  return `${raw.trim()} ${core}`;
}

export interface SwapMatch {
  /** The name as the program wrote it (filled out, e.g. "Seated Calf Raises"). */
  name: string;
  exercise?: Exercise;
  /** The option is the exercise being swapped, written another way. */
  same?: boolean;
  /** Gear named instead of an exercise; tapping filters the list. */
  gear?: string;
}

/** Muscle words in a name say nothing about the variation. */
const MUSCLE_WORD = new Set(['medium', 'grip', 'version', 'attachment', 'rope', 'biceps', 'triceps', 'chest', 'shoulder', 'delt', 'hamstring', 'glute', 'quad', 'calf', 'lat', 'back', 'ab']);
const bare = (k: string) => k.split(' ').filter((w) => w !== 'chest').sort().join(' ');
const sameWords = (a: string, b: string) => bare(a) === bare(b);

/**
 * Finds the exercise a program swap option means. Your own exercises with the same name come
 * first, then the closest name that does the same movement. Gear named in the option
 * ("Machine Rows") must match, and a variation it names ("Reverse") must be there. Returns no
 * exercise when nothing is close, so the sheet can offer to add it as your own.
 */
export function matchSwapOption(raw: string, target: Exercise, all: Exercise[], doneCount?: Map<string, number>): SwapMatch {
  const gear = gearOnly(raw);
  if (gear) return { name: raw.trim(), gear };
  const name = fillOut(raw, target);
  const key = moveKey(name);
  if (sameWords(key, moveKey(target.name))) return { name, exercise: target, same: true };
  const want = key.split(' ');
  const pat = patternOf(name);
  const byId = new Map(all.map((e) => [e.id, e]));
  let best: { e: Exercise; score: number } | null = null;
  for (const e0 of all) {
    const e = e0.aliasOf ? byId.get(e0.aliasOf) ?? e0 : e0;
    if (e.archived || e.id === target.id) continue;
    const ek = moveKey(e0.name);
    const have = new Set(ek.split(' '));
    let score: number;
    if (sameWords(ek, key)) score = 100;
    else {
      if (pat && patternOf(e0.name) !== pat) continue;
      let hit = 0;
      let missing = 0;
      for (const w of want) {
        if (have.has(w)) hit++;
        else if (EQUIP_WORD[w] && e.equipment === EQUIP_WORD[w]) hit++;
        else if (w === 'machine' && e.equipment === 'cable') hit += 0.5; // most gyms call a pulldown station a machine
        else if (EQUIP_WORD[w]) hit--; // asked for a machine, this one is not
        else if (KEY_VARIATION.has(w)) missing += 99; // a reverse curl is not a curl
        else if (!VARIATION.has(w) && !MUSCLE_WORD.has(w)) missing += pat ? 0.75 : 3;
        else if (VARIATION.has(w)) missing += 0.4;
      }
      const cover = hit / want.length;
      if (cover < 0.6) continue;
      const extra = [...have].filter((w) => !want.includes(w));
      score =
        cover * 40 -
        missing * 8 -
        extra.reduce((c, w) => c + (w === 'kettlebell' || w === 'band' ? 10 : VARIATION.has(w) ? 6 : MUSCLE_WORD.has(w) ? 0.3 : EQUIP_WORD[w] ? 0.5 : 1.5), 0);
    }
    if (e0.source === 'custom') score += 0.5;
    score += Math.min(doneCount?.get(e.id) ?? 0, 10) * 0.3;
    if (score >= 20 && (!best || score > best.score)) best = { e, score };
  }
  return { name, exercise: best?.e };
}

/** The "Swap options: A, B or C" line in a program note, split into names. */
export function programSwapNames(notes: string | undefined): string[] {
  const m = /swap options?\s*:\s*([^\n]+)/i.exec(notes ?? '');
  if (!m) return [];
  // Stop at the end of the sentence, but not at a full stop inside "(many variations.)".
  const line = m[1].split(/\.\s|\.$/)[0];
  return line.split(/,|\bor\b/i).map((x) => x.trim()).filter(Boolean);
}

/** A program note without its swap options, which the workout shows as a button instead (2.48). */
export function noteWithoutSwaps(notes: string | undefined): string {
  return (notes ?? '')
    .replace(/swap options?\s*:\s*[^\n]*?(?=\.\s|\.?$|\.?\n)\.?/im, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^ +/gm, '')
    .trim();
}

/** Gear for a new custom exercise, read from its name. */
export function gearFromName(name: string, fallback: string): string {
  const k = moveKey(name).split(' ');
  if (k.includes('smith')) return 'machine';
  for (const w of k) if (EQUIP_WORD[w]) return EQUIP_WORD[w];
  if (/\b(push up|pull up|chin up|dip)\b/.test(k.join(' '))) return 'body only';
  return fallback;
}
