import { beforeEach, describe, expect, it } from 'vitest';
import { addOwnItem, bagNeeds, KNOWN_GEAR, setPick, toggleKnown } from '../src/lib/bag';
import { buildBackup, parseBackup, restoreBackup } from '../src/lib/backup';
import { db, getSettings, RepwellDB, useDatabase } from '../src/lib/db';
import type { Bag, Exercise } from '../src/lib/types';

const ex = (id: string, name: string, equipment: string) => ({ id, name, equipment }) as Exercise;
const byId = new Map(
  [
    ex('dl', 'Barbell Deadlift', 'barbell'),
    ex('row', 'One-Arm Dumbbell Row', 'dumbbell'),
    ex('up', 'Upright Barbell Row', 'barbell'),
    ex('pull', 'Pullups', 'body only'),
    ex('sq', 'Barbell Squat', 'barbell'),
    ex('split', 'Split Squat with Dumbbells', 'dumbbell'),
    ex('bench', 'Barbell Bench Press - Medium Grip', 'barbell'),
    ex('kick', 'One-Legged Cable Kickback', 'cable'),
    ex('curl', 'Hammer Curls', 'dumbbell'),
    ex('bdip', 'Bench Dips', 'body only')
  ].map((e) => [e.id, e])
);
const full: Bag = { items: KNOWN_GEAR.map(({ id, name }) => ({ id, name })), picks: {} };
const on = (bag: Bag, uses: { exerciseId: string; target?: string }[], t: string | null = 't') =>
  bagNeeds(bag, t, uses, byId).filter((n) => n.on && !n.always).map((n) => n.item.id);
const use = (...ids: string[]) => ids.map((exerciseId) => ({ exerciseId }));

describe('what a workout needs from the bag (3.3)', () => {
  it('works it out from the exercises', () => {
    expect(on(full, use('dl', 'row'))).toEqual(['straps', 'belt', 'chalk']);
    expect(on(full, use('sq'))).toEqual(['belt', 'knee-sleeves', 'lifting-shoes']);
    expect(on(full, use('split'))).toEqual(['knee-sleeves']);
    expect(on(full, use('bench'))).toEqual(['wrist-wraps']);
    expect(on(full, use('kick'))).toEqual(['ankle-strap']);
    expect(on(full, use('curl', 'up', 'bdip'))).toEqual([]);
  });
  it('wants the dip belt only where the target says weighted', () => {
    expect(on(full, [{ exerciseId: 'pull', target: 'Weighted if you can, 3 x 12' }])).toEqual(['dip-belt', 'chalk']);
    expect(on(full, [{ exerciseId: 'pull', target: '3 x 12 max' }])).toEqual(['chalk']);
  });
  it('says which exercises an item is for, once each', () => {
    const straps = bagNeeds(full, 't', use('dl', 'row', 'dl', 'gone'), byId)[0];
    expect(straps.forIds).toEqual(['dl', 'row']);
  });
  it('keeps your own choice for that workout only', () => {
    const bag: Bag = { items: [{ id: 'straps', name: 'Wrist straps' }, { id: 'x', name: 'Towel' }], picks: { t: { straps: false, x: true } } };
    expect(on(bag, use('dl'))).toEqual(['x']);
    expect(on(bag, use('dl'), 'other')).toEqual(['straps']);
    expect(on(bag, use('dl'), null)).toEqual(['straps']);
  });
});

describe('changing the bag', () => {
  let n = 0;
  beforeEach(() => useDatabase(new RepwellDB(`bag-${n++}`)));
  it('keeps quick taps, own items without doubles, and choices when an item comes back', async () => {
    await Promise.all([toggleKnown('straps'), toggleKnown('belt'), setPick('t', 'belt', true)]);
    await addOwnItem('  Towel ');
    await addOwnItem('towel');
    await addOwnItem('chalk');
    await addOwnItem('   ');
    expect((await getSettings()).bag!.items.map((x) => x.name)).toEqual(['Wrist straps', 'Lifting belt', 'Towel', 'Chalk']);
    await toggleKnown('belt');
    await toggleKnown('belt');
    expect((await getSettings()).bag!.picks).toEqual({ t: { belt: true } });
  });
  it('comes back from a backup', async () => {
    await toggleKnown('straps');
    await setPick('t', 'straps', false);
    const file = parseBackup(JSON.stringify(await buildBackup()));
    await db.settings.clear();
    await restoreBackup(file, 'replace');
    expect((await getSettings()).bag).toEqual({ items: [{ id: 'straps', name: 'Wrist straps' }], picks: { t: { straps: false } } });
  });
});
