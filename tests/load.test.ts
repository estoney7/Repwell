import { describe, expect, it } from 'vitest';
import { guessLoadCount, makeLoadFactor } from '../src/lib/load';
import { workoutVolumeKg } from '../src/lib/calc';
import type { Exercise, Workout } from '../src/lib/types';

const ex = (id: string, name: string, equipment = 'dumbbell') => ({ id, name, equipment, primaryMuscles: [], secondaryMuscles: [], instructions: [], images: [], category: 'strength', source: 'library' }) as Exercise;

describe('dumbbell load count', () => {
  it('counts pairs twice and one arm or one dumbbell lifts once', () => {
    expect(guessLoadCount(ex('a', 'Dumbbell Bench Press'))).toBe(2);
    expect(guessLoadCount(ex('a', 'Hammer Curls'))).toBe(2);
    expect(guessLoadCount(ex('a', 'Close Grip Incline DB Press', 'dumbbell'))).toBe(2);
    expect(guessLoadCount(ex('a', 'One-Arm Dumbbell Row'))).toBe(1);
    expect(guessLoadCount(ex('a', 'Single Arm DB Skull Crusher'))).toBe(1);
    expect(guessLoadCount(ex('a', 'Goblet Squat', 'kettlebells'))).toBe(1);
    expect(guessLoadCount(ex('a', 'Bent-Arm Dumbbell Pullover'))).toBe(1);
    expect(guessLoadCount(ex('a', 'Concentration Curls'))).toBe(1);
    expect(guessLoadCount(ex('a', 'Standing Bent-Over Two-Arm Dumbbell Triceps Extension'))).toBe(2);
    expect(guessLoadCount(ex('a', 'Barbell Squat', 'barbell'))).toBe(1);
  });

  it('doubles a pair in total lifted, and an override wins', () => {
    const byId = new Map([ex('db', 'Dumbbell Bench Press'), ex('bb', 'Barbell Bench Press', 'barbell')].map((e) => [e.id, e]));
    const set = (kg: number, reps: number) => ({ id: String(Math.random()), weightKg: kg, reps, rpe: null, type: 'normal', done: true });
    const w = { id: 'w', name: 'x', startedAt: '', entries: [{ exerciseId: 'db', sets: [set(20, 10)] }, { exerciseId: 'bb', sets: [set(60, 5)] }] } as unknown as Workout;
    expect(workoutVolumeKg(w)).toBe(500);
    expect(workoutVolumeKg(w, makeLoadFactor(byId, undefined))).toBe(700);
    expect(workoutVolumeKg(w, makeLoadFactor(byId, { db: 1 }))).toBe(500);
  });
});
