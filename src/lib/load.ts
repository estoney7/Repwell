import type { Exercise, Settings } from './types';

/**
 * How many times the logged weight counts toward total lifted (volume).
 * Dumbbell weight is logged per dumbbell, so lifts done with a pair count it twice.
 * One arm lifts and lifts that use a single dumbbell (goblet squat, pullover,
 * concentration curl and the like) count it once, as logged. Everything else
 * counts once. Only totals use this: heaviest, estimated 1RM and rep records stay
 * per dumbbell, and muscle volume counts sets. Settings.loadCount overrides the guess.
 */
export type LoadCount = 1 | 2;
export type LoadFactor = (exerciseId: string) => number;
export const ONE: LoadFactor = () => 1;

const DUMBBELL = /dumbbell|\bdbs?\b/i;
const ONE_SIDE = /one.?arm|single|one.?leg|unilateral/i;
const ONE_DUMBBELL =
  /goblet|pullover|concentration|side bend|seated triceps press|tate press|plie|calf raise on a dumbbell|lying (pro|supi)nation|external rotation|vertical swing|waiter curl|standing dumbbell triceps extension|push.?up off/i;

export function isDumbbell(ex: Pick<Exercise, 'equipment' | 'name'>): boolean {
  return ex.equipment === 'dumbbell' || DUMBBELL.test(ex.name);
}

/** The app's guess for an exercise, before any override. */
export function guessLoadCount(ex: Pick<Exercise, 'equipment' | 'name'>): LoadCount {
  if (!isDumbbell(ex)) return 1;
  if (/two.?(arm|dumbbell)/i.test(ex.name)) return 2;
  if (ONE_SIDE.test(ex.name) || ONE_DUMBBELL.test(ex.name)) return 1;
  return 2;
}

export function loadCountFor(ex: Exercise | undefined, overrides: Settings['loadCount']): LoadCount {
  if (!ex) return 1;
  return overrides?.[ex.id] ?? guessLoadCount(ex);
}

export function makeLoadFactor(byId: Map<string, Exercise>, overrides: Settings['loadCount']): LoadFactor {
  const cache = new Map<string, number>();
  return (id) => {
    let f = cache.get(id);
    if (f == null) cache.set(id, (f = loadCountFor(byId.get(id), overrides)));
    return f;
  };
}
