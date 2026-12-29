import { db, getSettings } from './db';
import { newId, nowIso } from './ids';
import type { Bag, BagItem, Exercise, Settings } from './types';

/**
 * Gym bag (3.3): the things you own and carry, and which of them each workout needs.
 *
 * What a workout needs is worked out from its exercises, so it follows swaps and edits.
 * A tap on an item for one workout is kept as an exception for that workout only.
 */

/** The parts of a template exercise or a running one that matter here. */
export interface BagUse {
  exerciseId: string;
  target?: string;
}

interface Known {
  id: string;
  name: string;
  /** Whether an exercise usually calls for it. `all`: wanted at every workout. */
  fits: 'all' | ((name: string, equipment: string, target: string) => boolean);
}

const isDeadlift = (n: string) => /dead ?lift|\brdl\b|rack pull/.test(n);
const isRow = (n: string) => /\brows?\b/.test(n) && !/upright/.test(n);
const isPullUp = (n: string) => /pull-?\s?ups?\b|chin-?\s?ups?\b/.test(n);
const isDip = (n: string) => /\bdips?\b/.test(n) && !/bench dip/.test(n);
const freeWeight = (e: string) => e === 'barbell' || e === 'dumbbell';

/** Items offered to tick, in the order shown. */
export const KNOWN_GEAR: Known[] = [
  { id: 'straps', name: 'Wrist straps', fits: (n) => isDeadlift(n) || isRow(n) || /shrug/.test(n) },
  { id: 'ankle-strap', name: 'Ankle straps', fits: (n, e) => (e === 'cable' || /cable/.test(n)) && /kickback|adduct|abduct|hip/.test(n) && !/tricep/.test(n) },
  // The belt that hangs plates for dips and pull-ups; the lifting belt braces the back.
  { id: 'dip-belt', name: 'Weight belt', fits: (n, _e, t) => (isPullUp(n) || isDip(n)) && /weighted/.test(`${n} ${t}`) },
  { id: 'belt', name: 'Lifting belt', fits: (n, e) => e === 'barbell' && (isDeadlift(n) || (/squat/.test(n) && !/split/.test(n))) },
  {
    id: 'wrist-wraps',
    name: 'Wrist wraps',
    fits: (n, e) => freeWeight(e) && /bench press|incline.*(press|bench)|military|shoulder press|overhead press|\bohp\b|bradford|press behind neck/.test(n)
  },
  { id: 'knee-sleeves', name: 'Knee sleeves', fits: (n) => /squat|leg press|lunge/.test(n) },
  { id: 'elbow-sleeves', name: 'Elbow sleeves', fits: (n) => isDip(n) || /skull|tricep.*extension|close-?\s?grip.*bench press/.test(n) },
  { id: 'lifting-shoes', name: 'Lifting shoes', fits: (n) => /squat/.test(n) && !/split/.test(n) },
  { id: 'hip-pad', name: 'Barbell pad', fits: (n, e) => e === 'barbell' && /hip thrust|glute bridge/.test(n) },
  { id: 'bands', name: 'Resistance bands', fits: (n, e) => e === 'bands' || /\bband(s|ed)?\b/.test(n) },
  { id: 'chalk', name: 'Chalk', fits: (n) => isDeadlift(n) || isPullUp(n) },
  { id: 'gloves', name: 'Gloves', fits: 'all' }
];

export const EMPTY_BAG: Bag = { items: [], picks: {} };

export interface BagNeed {
  item: BagItem;
  on: boolean;
  /** Exercises that call for it; empty when you added it by hand. */
  forIds: string[];
  /** Worked out: wanted at every workout. */
  always: boolean;
}

/** Every item in the bag, and whether this workout needs it. */
export function bagNeeds(bag: Bag, templateId: string | null, uses: BagUse[], byId: Map<string, Exercise>): BagNeed[] {
  return bag.items.map((item) => {
    const known = KNOWN_GEAR.find((k) => k.id === item.id);
    const always = known?.fits === 'all';
    const fits = known && known.fits !== 'all' ? known.fits : null;
    const forIds = !fits
      ? []
      : [
          ...new Set(
            uses
              .filter((u) => {
                const e = byId.get(u.exerciseId);
                return !!e && fits(e.name.toLowerCase(), e.equipment, (u.target ?? '').toLowerCase());
              })
              .map((u) => u.exerciseId)
          )
        ];
    const guess = always || forIds.length > 0;
    const pick = templateId ? bag.picks[templateId]?.[item.id] : undefined;
    return { item, on: pick ?? guess, forIds, always };
  });
}

/** Changes the bag. Read and write happen together, so quick taps all stick. */
export function editBag(fn: (bag: Bag) => void): Promise<void> {
  return db.transaction('rw', db.settings, async () => {
    const s: Settings = await getSettings();
    const bag = structuredClone(s.bag ?? EMPTY_BAG);
    fn(bag);
    await db.settings.put({ ...s, bag, id: 'settings', updatedAt: nowIso() });
  });
}

/** Puts a known item in the bag, or takes it out. What was picked per workout is kept for next time. */
export const toggleKnown = (id: string) =>
  editBag((b) => {
    const at = b.items.findIndex((x) => x.id === id);
    const known = KNOWN_GEAR.find((k) => k.id === id);
    if (at >= 0) b.items.splice(at, 1);
    else if (known) b.items.push({ id, name: known.name });
  });

/** Adds your own item. A name already in the bag, or a known one, is not added twice. */
export async function addOwnItem(name: string): Promise<void> {
  const clean = name.trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!clean) return;
  const same = (x: { name: string }) => x.name.toLowerCase() === clean.toLowerCase();
  const known = KNOWN_GEAR.find(same);
  await editBag((b) => {
    if (!b.items.some(same)) b.items.push(known ? { id: known.id, name: known.name } : { id: newId(), name: clean });
  });
}

export const setPick = (templateId: string, itemId: string, on: boolean) =>
  editBag((b) => {
    b.picks[templateId] = { ...(b.picks[templateId] ?? {}), [itemId]: on };
  });
