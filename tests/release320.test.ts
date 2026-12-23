import { describe, expect, it } from 'vitest';
import { shortNames } from '../src/ui/progressTab';
import { bgValue } from '../src/ui/settings';

describe('time per workout, one line each (3.2)', () => {
  it('puts each kind of workout under its own heading', () => {
    expect(shortNames(['Day 1: Chest and Back (Strength)', 'Day 2: Legs (Strength)', 'Day 5: Legs (Hypertrophy)'])).toEqual([
      { num: '1', name: 'Chest and Back', tag: null, head: 'Strength' },
      { num: '2', name: 'Legs', tag: null, head: null },
      { num: '5', name: 'Legs', tag: null, head: 'Hypertrophy' }
    ]);
  });
  it('keeps the kind beside the name when the kinds are mixed', () => {
    const r = shortNames(['Day 1: Legs (Strength)', 'Day 2: Legs (Hypertrophy)', 'Day 3: Push (Strength)']);
    expect(r.map((x) => x.tag)).toEqual(['Strength', 'Hypertrophy', 'Strength']);
    expect(r.every((x) => x.head === null)).toBe(true);
  });
  it('heads workouts of no kind when they follow others, and leaves plain names alone', () => {
    expect(shortNames(['Day 1: Legs (Strength)', 'Home workout']).map((x) => x.head)).toEqual(['Strength', 'Other workouts']);
    expect(shortNames(['Push', 'Day 4', 'Day 2 - Pull'])).toEqual([
      { num: null, name: 'Push', tag: null, head: null },
      { num: null, name: 'Day 4', tag: null, head: null },
      { num: '2', name: 'Pull', tag: null, head: null }
    ]);
  });
});

describe('backgrounds (3.2)', () => {
  it('knows every saved background and falls back to Glow', () => {
    for (const id of ['glow', 'plain', 'beat', 'retro']) expect(bgValue(id)).toBe(id);
    expect(bgValue('gone')).toBe('glow');
    expect(bgValue(undefined)).toBe('glow');
  });
});
