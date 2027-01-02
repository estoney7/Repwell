import { describe, expect, it } from 'vitest';
import { moveAfterTick, nextSetPosition } from '../src/lib/workouts';
import type { LoggedSet, SetType, Workout, WorkoutEntry } from '../src/lib/types';

let clock = 0;
const entry = (id: string, supersetId: string | null, types: SetType[]): WorkoutEntry => ({
  id, exerciseId: id, restSec: 60, supersetId, notes: '',
  sets: types.map((type, i): LoggedSet => ({ id: `${id}${i + 1}`, type, weightKg: 50, reps: 8, rpe: null, done: false, completedAt: null }))
});
const workout = (...entries: WorkoutEntry[]): Workout => ({ id: 'w', name: '', templateId: null, startedAt: '', endedAt: null, notes: '', updatedAt: '', entries });
const N: SetType = 'normal';
/** Ticks a set and says where the page goes. */
const tick = (w: Workout, setId: string) => {
  const e = w.entries.find((x) => x.sets.some((s) => s.id === setId))!;
  Object.assign(e.sets.find((s) => s.id === setId)!, { done: true, completedAt: new Date(++clock * 60_000).toISOString() });
  return moveAfterTick(w, e.id)?.setId ?? null;
};

describe('moving on inside a superset (3.4)', () => {
  it('goes round three exercises, then on to the exercise after the superset', () => {
    const w = workout(entry('a', 'g', [N, N]), entry('b', 'g', [N, N]), entry('c', 'g', [N, N]), entry('d', null, [N]));
    expect(['a1', 'b1', 'c1', 'a2', 'b2', 'c2'].map((s) => tick(w, s))).toEqual(['b1', 'c1', 'a2', 'b2', 'c2', 'd1']);
  });
  it('outside a superset, moves on once the exercise is finished (3.6)', () => {
    const w = workout(entry('a', null, [N, N]), entry('b', null, [N]));
    expect(['a1', 'a2', 'b1'].map((s) => tick(w, s))).toEqual([null, 'b1', null]);
  });
  it('passes over an exercise with no sets left', () => {
    const w = workout(entry('a', 'g', [N]), entry('b', 'g', [N, N, N]));
    expect(['a1', 'b1', 'b2', 'b3'].map((s) => tick(w, s))).toEqual(['b1', null, null, null]);
  });
  it('finishes warm ups first, and they do not count as rounds', () => {
    const w = workout(entry('a', 'g', ['warmup', 'warmup', N, N]), entry('b', 'g', [N, N]));
    expect(['a1', 'a2', 'a3', 'b1', 'a4', 'b2'].map((s) => tick(w, s))).toEqual([null, null, 'b1', 'a4', 'b2', null]);
  });
  it('does a drop set before moving on', () => {
    const w = workout(entry('a', 'g', [N, 'drop', N]), entry('b', 'g', [N, N]));
    expect(['a1', 'a2', 'b1', 'a3', 'b2'].map((s) => tick(w, s))).toEqual([null, 'b1', 'a3', 'b2', null]);
  });
  it('is not held back by a skipped warm up', () => {
    const w = workout(entry('a', 'g', ['warmup', N, N]), entry('b', 'g', [N, N]));
    expect(tick(w, 'a2')).toBe('b1');
    expect(nextSetPosition(w)).toEqual({ entryIndex: 1, setIndex: 0 });
  });
});
