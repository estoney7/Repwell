import { describe, expect, it } from 'vitest';
import { buildWorkouts, findDuplicates, guessMapping, jsonToTable, matchExercise, parseDate, parseDelimited, parseDurationSec } from '../src/lib/importer';
import type { Exercise } from '../src/lib/types';

const strongStyle = `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
2026-05-11 18:30,Upper A,01:02:00,Bench Press (Barbell),1,185,8,,,"Paused, first rep",Felt strong,8
2026-05-11 18:30,Upper A,01:02:00,Bench Press (Barbell),2,185,7,,,,Felt strong,
2026-05-11 18:30,Upper A,01:02:00,Treadmill,1,,,2,600,,Felt strong,
2026-05-13 07:00,Lower A,45m,Mystery Lift,1,100,5,,,,,`;

const ex = (id: string, name: string): Exercise => ({ id, name, category: 'strength', equipment: 'barbell', primaryMuscles: [], secondaryMuscles: [], instructions: [], images: [], source: 'library' });
const lib = [ex('lib:bench', 'Barbell Bench Press'), ex('lib:squat', 'Barbell Squat'), ex('lib:tread', 'Treadmill')];

describe('importer parsing', () => {
  it('parses quoted CSV and TSV', () => {
    const t = parseDelimited(strongStyle);
    expect(t.headers[3]).toBe('Exercise Name');
    expect(t.rows[0][9]).toBe('Paused, first rep');
    expect(parseDelimited('a\tb\n1\t2').rows[0]).toEqual(['1', '2']);
  });
  it('reads flat JSON arrays', () => {
    const t = jsonToTable('[{"date":"2026-01-01","exercise":"Squat","reps":5},{"date":"2026-01-01","exercise":"Squat","weight":100}]');
    expect(t.headers).toEqual(['date', 'exercise', 'reps', 'weight']);
    expect(t.rows[1]).toEqual(['2026-01-01', 'Squat', '', '100']);
  });
  it('guesses Strong and Hevy style columns', () => {
    const m = guessMapping(parseDelimited(strongStyle).headers);
    expect(m).toMatchObject({ date: 0, workout: 1, duration: 2, exercise: 3, setOrder: 4, weight: 5, reps: 6, notes: 9, workoutNotes: 10, rpe: 11 });
    const h = guessMapping(['title', 'start_time', 'end_time', 'exercise_title', 'set_index', 'set_type', 'weight_kg', 'reps', 'rpe']);
    expect(h).toMatchObject({ workout: 0, date: 1, endDate: 2, exercise: 3, setOrder: 4, setType: 5, weightKg: 6, reps: 7, rpe: 8 });
  });
  it('parses common date and duration formats', () => {
    expect(parseDate('2026-05-11 18:30')!.getHours()).toBe(18);
    expect(parseDate('11 May 2026, 18:30')!.getDate()).toBe(11);
    expect(parseDate('03/04/2026', 'dmy')!.getMonth()).toBe(3);
    expect(parseDate('03/04/2026', 'mdy')!.getMonth()).toBe(2);
    expect(parseDate('25/04/2026')!.getMonth()).toBe(3);
    expect(parseDate('5/11/2026 6:30 PM', 'mdy')!.getHours()).toBe(18);
    expect(parseDurationSec('01:02:00')).toBe(3720);
    expect(parseDurationSec('1h 5m')).toBe(3900);
  });
  it('matches "Bench Press (Barbell)" to Barbell Bench Press', () => {
    expect(matchExercise('Bench Press (Barbell)', lib)?.id).toBe('lib:bench');
    expect(matchExercise('Mystery Lift', lib)).toBeUndefined();
  });
});

describe('building workouts', () => {
  const t = parseDelimited(strongStyle);
  const mapping = guessMapping(t.headers);
  const exerciseMap = new Map([['Bench Press (Barbell)', 'lib:bench'], ['Treadmill', 'lib:tread'], ['Mystery Lift', 'new:Mystery Lift']]);
  const opts = { mapping, unit: 'lb' as const, dateOrder: 'auto' as const, exerciseMap, sourceLabel: 'strong.csv' };

  it('groups rows into workouts, converts lb to kg, drops cardio rows', () => {
    const r = buildWorkouts(t, opts);
    expect(r.workouts).toHaveLength(2);
    const [a, b] = r.workouts;
    expect(a.name).toBe('Upper A');
    expect(a.entries).toHaveLength(1);
    expect(a.entries[0].sets.map((s) => s.reps)).toEqual([8, 7]);
    expect(a.entries[0].sets[0].weightKg).toBeCloseTo(83.91, 2);
    expect(a.entries[0].sets[0].rpe).toBe(8);
    expect(a.entries[0].notes).toBe('Paused, first rep');
    expect(new Date(a.endedAt!).getTime() - new Date(a.startedAt).getTime()).toBe(3720000);
    expect(b.entries[0].exerciseId).toBe('new:Mystery Lift');
  });
  it('gives the same ids on a second import, so duplicates are caught', () => {
    const first = buildWorkouts(t, opts).workouts;
    const second = buildWorkouts(t, opts).workouts;
    expect(second.map((w) => w.id)).toEqual(first.map((w) => w.id));
    expect(findDuplicates(second, first).size).toBe(2);
  });
  it('catches an overlapping later export and a workout logged here the same day', () => {
    const first = buildWorkouts(t, opts).workouts;
    // Renamed in the other app and a set removed: new id, different set count.
    const edited = first.map((w) => ({ ...w, id: w.id + 'x', name: w.name + ' (edited)', entries: w.entries.map((e) => ({ ...e, sets: e.sets.slice(0, 1) })) }));
    expect(findDuplicates(edited, first).size).toBe(2);
    // Same day, logged here at a different time with the same name.
    const here = { ...first[0], id: 'mine', startedAt: new Date(new Date(first[0].startedAt).getTime() + 3 * 3600000).toISOString(), entries: [] };
    expect(findDuplicates([first[0]], [here]).size).toBe(1);
    // A different workout the same day is not a duplicate.
    const other = { ...here, name: 'Something else' };
    expect(findDuplicates([first[0]], [other]).size).toBe(0);
  });
});

describe('exercise matching prefers the plain lift', () => {
  const lib2 = [ex('d', 'Decline Barbell Bench Press'), ex('m', 'Barbell Bench Press - Medium Grip'), ex('w', 'Wide-Grip Barbell Bench Press'), ex('s', 'Barbell Squat'), ex('f', 'Front Barbell Squat')];
  it('bench and squat', () => {
    expect(matchExercise('Bench Press (Barbell)', lib2)?.id).toBe('m');
    expect(matchExercise('Squat (Barbell)', lib2)?.id).toBe('s');
    expect(matchExercise('Decline Bench Press', lib2)?.id).toBe('d');
  });
});

import { detectFormat, matchKey } from '../src/lib/importer';
describe('Caliber export', () => {
  const csv = '"Date","Title","Exercise","Set #","Reps","Weight","Time"\n"2026-10-28","Legs","Barbell Hip Thrust","1","12","135.0",""\n"2026-10-28","Legs","Machine Seated Calf Raise (timed)","1","","95.0","10"\n';
  it('is recognised, and its Time column is not read as workout length', () => {
    const t = parseDelimited(csv);
    expect(detectFormat(t.headers)).toBe('caliber-strength');
    expect(detectFormat(['Date', 'Title', 'Distance', 'Time', 'Calories', 'Level', 'Speed'])).toBe('caliber-cardio');
  });
  it('matches plurals, abbreviations and training notes, and refuses added variations', () => {
    expect(matchKey('Wide Grip Bent Over BB Rows')).toBe(matchKey('Wide Grip Bent Over Barbell Row'));
    expect(matchKey('Lateral grip pull-ups')).toBe(matchKey('Lateral Grip Pull-Up'));
    expect(matchKey('Dumbbell Fly (hypertrophy)')).toBe(matchKey('Dumbbell Fly'));
    const lib = [
      { id: 'a', name: 'Reverse Barbell Preacher Curls', source: 'library' },
      { id: 'b', name: 'B-Stance Hip Thrust', source: 'custom' }
    ] as any;
    expect(matchExercise('Barbell Preacher Curl', lib)).toBeUndefined();
    expect(matchExercise('B-Stance Hip Thrusts', lib)?.id).toBe('b');
  });
});
