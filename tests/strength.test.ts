import { describe, expect, it } from 'vitest';
import { balanceLabel, patternFor, standardRatio, strengthScore, tierFor } from '../src/lib/strength';
import type { Workout } from '../src/lib/types';

const names: Record<string, string> = { sq: 'Barbell Squat', dl: 'Barbell Deadlift', bp: 'Barbell Bench Press - Medium Grip', pu: 'Pullups', ohp: 'Standing Military Press', curl: 'Barbell Curl' };
function w(date: string, sets: [string, number | null, number][]): Workout {
  return {
    id: date + Math.random(),
    name: 'x',
    templateId: null,
    startedAt: date,
    endedAt: date,
    notes: '',
    updatedAt: date,
    entries: sets.map(([ex, kg, reps], i) => ({
      id: String(i),
      exerciseId: ex,
      restSec: 0,
      supersetId: null,
      notes: '',
      sets: [{ id: 's' + i, type: 'normal', weightKg: kg, reps, rpe: null, done: true, completedAt: date }]
    }))
  };
}
const at = new Date('2026-12-13T12:00:00Z');
const male = { sex: 'male' as const, birthYear: 1996, bodyweightKg: 83 };

describe('strength score', () => {
  it('maps exercise names to patterns and skips the rest', () => {
    expect(patternFor('Barbell Squat')?.pattern).toBe('squat');
    expect(patternFor('Front Barbell Squat')?.factor).toBeCloseTo(1 / 0.85);
    expect(patternFor('Romanian Deadlift')?.pattern).toBe('hinge');
    expect(patternFor('Wide Grip Incline Barbell Press')?.pattern).toBe('hpush');
    expect(patternFor('Lateral Grip Pull-Up')?.bodyweight).toBe(true);
    expect(patternFor('Wide Grip Bent Over Barbell Row')?.pattern).toBe('hpull');
    expect(patternFor('Reverse Grip Bent-Over Rows')?.pattern).toBe('hpull');
    expect(patternFor('Bulgarian Split Squat')).toBeUndefined();
    expect(patternFor('Dumbbell Bench Press')).toBeUndefined();
    expect(patternFor('Decline Barbell Bench Press')).toBeUndefined();
    expect(patternFor('Band Assisted Pull-Up')).toBeUndefined();
    expect(patternFor('Barbell Curl')).toBeUndefined();
  });

  it('scores the median competitor at 100 and uses only sets of 10 reps or fewer', () => {
    // An 83 kg man squatting 2.28 x bodyweight for a single matches the published median.
    const r = strengthScore([w('2026-12-01T12:00:00Z', [['sq', 2.28 * 83, 1], ['bp', 200, 15]])], (id) => names[id], male, at)!;
    expect(r.patterns.map((p) => p.pattern)).toEqual(['squat']);
    expect(r.patterns[0].score).toBe(100);
    expect(r.tier).toBe('Elite');
    expect(r.balance).toBeNull();
  });

  it('ignores workouts older than 90 days', () => {
    const r = strengthScore([w('2026-08-01T12:00:00Z', [['sq', 150, 5]])], (id) => names[id], male, at)!;
    expect(r.score).toBeNull();
  });

  it('adds bodyweight for pull-ups and reports balance and lagging patterns', () => {
    const r = strengthScore(
      [w('2026-12-01T12:00:00Z', [['sq', 140, 5], ['dl', 180, 5], ['bp', 100, 5], ['ohp', 40, 5], ['pu', null, 8]])],
      (id) => names[id],
      male,
      at
    )!;
    const pu = r.patterns.find((p) => p.pattern === 'vpull')!;
    expect(pu.e1rmKg).toBeCloseTo(83 * (1 + 8 / 30));
    expect(r.balance).not.toBeNull();
    expect(r.lagging[0]).toBe('vpush');
    expect(balanceLabel(95)).toBe('Even');
  });

  it('lowers the standard with age and keeps it flat from 18 to 35', () => {
    expect(standardRatio('squat', 'male', 20)).toBeCloseTo(standardRatio('squat', 'male', 35));
    expect(standardRatio('squat', 'male', 60)).toBeLessThan(standardRatio('squat', 'male', 35));
    expect(standardRatio('squat', 'male', 47.5)).toBeCloseTo((2.28 * 2.58) / 2.83);
    expect(standardRatio('hpush', 'female', 30)).toBeCloseTo(0.96);
  });

  it('needs sex and bodyweight', () => {
    expect(strengthScore([], () => undefined, { sex: null, birthYear: null, bodyweightKg: 80 })).toBeNull();
    expect(tierFor(54)).toBe('Novice');
    expect(tierFor(55)).toBe('Intermediate');
  });
});
