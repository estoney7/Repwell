import { describe, expect, it } from 'vitest';
import { blocksOf, finishedBlocks } from '../src/lib/workouts';
import type { WorkoutEntry } from '../src/lib/types';

/** An exercise with one set per time given; null is a set not ticked yet. */
const entry = (id: string, supersetId: string | null, ...times: (number | null)[]): WorkoutEntry => ({
  id, exerciseId: id, restSec: 60, supersetId, notes: '',
  sets: times.map((t, i) => ({ id: `${id}${i}`, type: 'normal', weightKg: 50, reps: 8, rpe: null, done: t != null, completedAt: t == null ? null : new Date(t * 60_000).toISOString() }))
});

describe('finished exercises left behind (3.5)', () => {
  it('treats a superset as one block', () => {
    const list = [entry('a', null, 1), entry('b', 'g', 2), entry('c', 'g', 3), entry('d', 'h', 4), entry('e', null, 5)];
    expect(blocksOf(list).map((b) => b.entries.map((e) => e.id).join(''))).toEqual(['a', 'bc', 'd', 'e']);
  });
  it('a superset only counts once every exercise in it is finished', () => {
    expect(finishedBlocks([entry('a', 'g', 1, 3), entry('b', 'g', 2, null), entry('c', null, 4)])).toEqual(['c']);
    expect(finishedBlocks([entry('a', 'g', 1, 3), entry('b', 'g', 2, 4), entry('c', null, 5)])).toEqual(['a', 'c']);
  });
  it('goes by when they were finished, not by place in the list', () => {
    expect(finishedBlocks([entry('a', null, 9), entry('b', null, 2), entry('c', null, 5, null), entry('d', null, 4)])).toEqual(['b', 'd', 'a']);
  });
  it('an exercise without sets is not finished', () => {
    expect(finishedBlocks([entry('a', null), entry('b', null, 1)])).toEqual(['b']);
  });
});
