import { describe, expect, it } from 'vitest';
import { timeByWorkout } from '../src/lib/duration';
import type { Template, Workout } from '../src/lib/types';

const MIN = 60000;
const now = new Date('2026-12-21T12:00:00Z').getTime();
const tpl = (id: string, name: string, order?: number): Template => ({ id, name, notes: '', items: [], program: order ? 'P' : undefined, programOrder: order, createdAt: '', updatedAt: '' });
let k = 0;
const w = (daysAgo: number, min: number, templateId: string | null, name = 'Workout'): Workout => {
  const s = now - daysAgo * 86400000;
  return { id: 'w' + k++, name, templateId, startedAt: new Date(s).toISOString(), endedAt: new Date(s + min * MIN).toISOString(), notes: '', entries: [], updatedAt: '' };
};

describe('time per workout', () => {
  it('averages each day on its own, newest 6, skipping implausible lengths', () => {
    const ws = [w(1, 60, 'a'), w(2, 90, 'b'), w(3, 50, 'a'), w(4, 2, 'a'), w(5, 70, 'a'), w(6, 300, 'b'), w(8, 80, 'b')];
    const r = timeByWorkout(ws, [tpl('a', 'Day 1', 1), tpl('b', 'Day 2', 2)], 6, 180, now);
    expect(r.map((x) => [x.name, x.avgMs / MIN, x.n, x.lastMs / MIN, x.shortestMs / MIN, x.longestMs / MIN])).toEqual([
      ['Day 1', 60, 3, 60, 50, 70],
      ['Day 2', 85, 2, 90, 80, 90]
    ]);
  });
  it('caps at the newest sessions and drops old ones', () => {
    const ws = [w(1, 40, 'a'), w(2, 40, 'a'), w(3, 100, 'a'), w(400, 60, 'c')];
    const r = timeByWorkout(ws, [tpl('a', 'Push'), tpl('c', 'Old')], 2, 180, now);
    expect(r).toHaveLength(1);
    expect(r[0].avgMs).toBe(40 * MIN);
  });
  it('groups workouts without a template by name, program days first', () => {
    const ws = [w(1, 45, null, 'Legs'), w(2, 55, null, 'legs '), w(3, 30, 'a')];
    const r = timeByWorkout(ws, [tpl('a', 'Day 1', 1)], 6, 180, now);
    expect(r.map((x) => [x.name, x.avgMs / MIN])).toEqual([['Day 1', 30], ['Legs', 50]]);
  });
});
