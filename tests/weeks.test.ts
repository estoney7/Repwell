import { describe, expect, it } from 'vitest';
import { oldestWeekOffset, weekFrom, weekLabel } from '../src/lib/weeks';

const now = new Date(2026, 11, 20, 20, 51); // Sunday 20 Dec 2026

describe('week strip paging', () => {
  it('finds the Monday of each week', () => {
    expect(weekFrom(0, now).toDateString()).toBe(new Date(2026, 11, 14).toDateString());
    expect(weekFrom(-1, now).toDateString()).toBe(new Date(2026, 11, 7).toDateString());
    expect(weekFrom(1, now).toDateString()).toBe(new Date(2026, 11, 21).toDateString());
  });
  it('names the weeks', () => {
    expect(weekLabel(0, now)).toBe('This week');
    expect(weekLabel(-1, now)).toBe('Last week');
    expect(weekLabel(1, now)).toBe('Next week');
    expect(weekLabel(-2, now)).toBe('Nov 30 to Dec 6');
    expect(weekLabel(-3, now)).toBe('Nov 23 to 29');
    expect(weekLabel(-60, now)).toMatch(/, 2025$/);
  });
  it('goes back as far as the oldest workout', () => {
    expect(oldestWeekOffset([], now)).toBe(0);
    expect(oldestWeekOffset([{ startedAt: new Date(2026, 11, 16).toISOString() }], now)).toBe(0);
    expect(oldestWeekOffset([{ startedAt: new Date(2026, 11, 16).toISOString() }, { startedAt: new Date(2026, 10, 2, 7).toISOString() }], now)).toBe(-6);
    // Across the November clock change.
    expect(oldestWeekOffset([{ startedAt: new Date(2026, 9, 26).toISOString() }], now)).toBe(-7);
  });
});
