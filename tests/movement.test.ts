import { describe, expect, it } from 'vitest';
import lib from '../src/data/exercises.json';
import type { Exercise } from '../src/lib/types';
import { matchSwapOption, moveKey, patternOf, programSwapNames } from '../src/lib/movement';
import { suggestSubstitutes } from '../src/lib/substitutes';

const all = (lib as Omit<Exercise, 'source'>[]).map((e) => ({ ...e, source: 'library' as const }));
const byId = new Map(all.map((e) => [e.id, e]));
const ex = (id: string) => byId.get(`lib:${id}`)!;

describe('movement patterns', () => {
  it('reads the movement from the name', () => {
    expect(patternOf('Reverse Flyes')).toBe('rear-delt');
    expect(patternOf('Facepulls')).toBe('rear-delt');
    expect(patternOf('Bent Over Lateral Raises')).toBe('rear-delt');
    expect(patternOf('Dumbbell Flyes')).toBe('chest-fly');
    expect(patternOf('Dumbbell Shoulder Press')).toBe('overhead-press');
    expect(patternOf('Front Dumbbell Raise')).toBe('front-raise');
    expect(patternOf('Upright Barbell Row')).toBe('lateral-raise');
    expect(patternOf('Bent Over Barbell Row')).toBe('row');
    expect(patternOf('Barbell Squat To A Bench')).toBe('squat');
    expect(patternOf('Close-Grip Barbell Bench Press')).toBe('triceps');
  });
  it('evens out spellings', () => {
    expect(moveKey('DB Chest Flies')).toBe('dumbbell chest fly');
    expect(moveKey('Pull-Ups')).toBe('pull up');
    expect(moveKey('Barbell OHP')).toBe('barbell overhead press');
  });
});

describe('program swap options', () => {
  it('splits the note', () => {
    expect(programSwapNames('Slow negatives. Swap options: Face Pulls, Bent Over Lateral Raises or Cables.')).toEqual(['Face Pulls', 'Bent Over Lateral Raises', 'Cables']);
  });
  it('matches names written another way', () => {
    const t = ex('Reverse_Flyes');
    expect(matchSwapOption('Facepulls', t, all).exercise?.id).toBe('lib:Face_Pull');
    expect(matchSwapOption('Reverse Cable Fly', t, all).exercise?.id).toBe('lib:Cable_Rear_Delt_Fly');
    expect(patternOf(matchSwapOption('Bent Over Lateral Raises', t, all).exercise!.name)).toBe('rear-delt');
    expect(matchSwapOption('Pec Dec', ex('Cable_Crossover'), all).exercise?.id).toBe('lib:Butterfly');
    expect(matchSwapOption('Dumbbell OHP', ex('Standing_Military_Press'), all).exercise?.id).toBe('lib:Dumbbell_Shoulder_Press');
  });
  it('fills out a one word option from the exercise', () => {
    expect(matchSwapOption('Seated', ex('Standing_Calf_Raises'), all).exercise?.id).toBe('lib:Seated_Calf_Raise');
  });
  it('treats gear as a filter and leaves unknown names unmatched', () => {
    expect(matchSwapOption('Cables', ex('Side_Lateral_Raise'), all).gear).toBe('cable');
    expect(matchSwapOption('Seal Rows', ex('Bent_Over_Barbell_Row'), all).exercise).toBeUndefined();
    // A reverse curl is not a plain curl.
    expect(matchSwapOption('Reverse EZ Bar Curls', ex('Hammer_Curls'), all).exercise?.name ?? '').not.toBe('EZ-Bar Curl');
  });
  it('spots the exercise being swapped, written another way', () => {
    expect(matchSwapOption('Chest Press Machine', ex('Leverage_Chest_Press'), all).same).toBe(true);
  });
});

describe('swap suggestions follow the movement', () => {
  it('gives rear delt moves for a reverse fly, not presses', () => {
    const done = new Map([['lib:Dumbbell_Shoulder_Press', 31], ['lib:Front_Dumbbell_Raise', 19]]);
    const out = suggestSubstitutes(ex('Reverse_Flyes'), all, byId, { doneCount: done, limit: 10 });
    expect(out.length).toBeGreaterThan(5);
    for (const s of out) expect(['rear-delt', 'row']).toContain(patternOf(s.exercise.name));
  });
  it('puts flys before presses for a fly', () => {
    const out = suggestSubstitutes(ex('Butterfly'), all, byId, { limit: 5 });
    for (const s of out) expect(patternOf(s.exercise.name)).toBe('chest-fly');
  });
  it('still works on muscles when the name says nothing', () => {
    const out = suggestSubstitutes({ ...ex('Barbell_Squat'), id: 'x', name: 'Mystery Move' }, all, byId, { limit: 5 });
    expect(out.length).toBe(5);
  });
});
