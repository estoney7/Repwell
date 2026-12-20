import { describe, expect, it } from 'vitest';
import { estimateRemaining, estimateTemplate, fmtLength, planMs, roundEstimate } from '../src/lib/duration';
import { weightAt } from '../src/lib/body';
import { overlayInRange } from '../src/ui/exercises';
import type { Template, Workout } from '../src/lib/types';

const set = (done = true) => ({ id: Math.random().toString(36), type: 'normal' as const, weightKg: 50, reps: 8, rpe: null, done, completedAt: null });
const tpl = (sets = [3, 3, 3]): Template => ({
  id: 't1', name: 'Day 1', notes: '', createdAt: '', updatedAt: '',
  items: sets.map((n, i) => ({ id: `i${i}`, exerciseId: `lib:${i}`, restSec: 90, supersetId: null, notes: '', sets: Array.from({ length: n }, () => ({ reps: 8, weightKg: null, rpe: null, type: 'normal' as const })) }))
});
const wk = (min: number, sets: number, templateId: string | null = 't1', start = '2026-12-01T18:00:00Z'): Workout => ({
  id: Math.random().toString(36), name: 'x', templateId, startedAt: start,
  endedAt: new Date(new Date(start).getTime() + min * 60000).toISOString(), notes: '', updatedAt: '',
  entries: [{ id: 'e', exerciseId: 'lib:0', restSec: 90, supersetId: null, notes: '', sets: Array.from({ length: sets }, () => set()) }]
});

describe('workout length estimate', () => {
  it('uses rest times before there is any history', () => {
    // 3 exercises x 3 sets: 3 min setup + 9 x 40 s work + 8 rests x 90 s = 180 + 360 + 720 s
    expect(planMs(tpl())).toBe(1260_000);
    expect(estimateTemplate(tpl(), [])).toEqual({ ms: 1260_000, basis: 'plan', n: 0 });
  });

  it('rests once per superset round', () => {
    const t = tpl([2, 2]);
    t.items[0].supersetId = 'g';
    t.items[1].supersetId = 'g';
    // 2 setups + 4 sets x 40 s + 1 rest (the last round has none)
    expect(planMs(t)).toBe((120 + 160 + 90) * 1000);
  });

  it('scales your pace on this day to the sets in the template now', () => {
    const history = [wk(45, 9), wk(60, 9), wk(50, 10)];
    const e = estimateTemplate(tpl([4, 4, 4]), history)!;
    expect(e.basis).toBe('history');
    expect(e.n).toBe(3);
    // median pace 5 min per set x 12 sets
    expect(e.ms).toBe(60 * 60000);
  });

  it('falls back to your pace on other days, and skips sessions with no real times', () => {
    const other = [wk(30, 10, 'x'), wk(40, 10, 'x'), wk(20, 10, 'x'), wk(0, 10, 'x'), wk(600, 10, 'x')];
    const e = estimateTemplate(tpl(), other)!;
    expect(e.basis).toBe('pace');
    expect(e.n).toBe(3);
    expect(e.ms).toBe(3 * 60000 * 9);
  });

  it('estimates time left from the pace today once 3 sets are done', () => {
    const w = wk(0, 0, 't1', '2026-12-20T18:00:00Z');
    w.endedAt = null;
    w.entries[0].sets = [set(), set(), set(), set(), set(false), set(false)];
    const now = new Date('2026-12-20T18:20:00Z').getTime();
    expect(estimateRemaining(w, [], now)).toBe(10 * 60000);
    w.entries[0].sets.forEach((s) => (s.done = true));
    expect(estimateRemaining(w, [], now)).toBeNull();
  });

  it('formats and rounds', () => {
    expect(fmtLength(roundEstimate(53 * 60000))).toBe('55\u00a0min');
    expect(fmtLength(roundEstimate(22.4 * 60000))).toBe('22\u00a0min');
    expect(fmtLength(95 * 60000)).toBe('1\u00a0h\u00a035\u00a0min');
  });
});

describe('bodyweight against lifts', () => {
  const D = 86_400_000;
  const pts = [{ t: 10 * D, v: 180 }, { t: 20 * D, v: 182 }, { t: 60 * D, v: 178 }];
  it('takes the weigh in on or before the session, or soon after', () => {
    expect(weightAt(pts, 15 * D)).toBe(180);
    expect(weightAt(pts, 20 * D)).toBe(182);
    expect(weightAt(pts, 5 * D)).toBe(180);
    expect(weightAt(pts, 55 * D)).toBe(178);
    expect(weightAt(pts, -30 * D)).toBeNull();
    expect(weightAt(pts, 100 * D)).toBeNull();
  });
  it('carries the overlay line to both edges of the chart', () => {
    const o = overlayInRange(pts, 15 * D, 30 * D);
    expect(o.map((p) => [p.t / D, p.v, p.real])).toEqual([[15, 180, false], [20, 182, true], [30, 182, false]]);
    expect(overlayInRange(pts, 0, 5 * D)).toEqual([]);
  });
});
