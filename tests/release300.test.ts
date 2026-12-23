import { describe, expect, it } from 'vitest';
import { splitTitle } from '../src/ui/home';
import { ACCENTS, deepen } from '../src/lib/theme';

describe('workout titles (3.0)', () => {
  it('splits a trailing bracket into a tag', () => {
    expect(splitTitle('Back and Biceps (Strength)')).toEqual({ main: 'Back and Biceps', tag: 'Strength' });
    expect(splitTitle('Chest (Hypertrophy) ')).toEqual({ main: 'Chest', tag: 'Hypertrophy' });
  });
  it('leaves every other name whole', () => {
    for (const n of ['Legs', '(Light)', 'Push (A) and pull', 'Arms (a very long remark that is not a tag)', ''])
      expect(splitTitle(n)).toEqual({ main: n, tag: null });
  });
});

describe('readable colours (3.0)', () => {
  const lum = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v * t + b[i] * (1 - t));
  it.each(ACCENTS)('$label reads on the next set row, on buttons and in the light theme', ({ id, hex: h, ink }) => {
    const a = hex(h);
    // The row for the set to do next: 17% accent over the card.
    const card = mix(a, hex('#15181d'), 0.035);
    expect(ratio(hex('#f4f6f8'), mix(a, card, 0.17))).toBeGreaterThan(7);
    expect(ratio(a, mix(a, card, 0.17))).toBeGreaterThan(3); // the large set number
    expect(ratio(a, hex(ink))).toBeGreaterThan(4.5);
    const keep = ['white', 'steel', 'gold', 'lime'].includes(id) ? 0.42 : 0.55;
    expect(ratio(hex(deepen(a.join(', '), keep).hex), [255, 255, 255])).toBeGreaterThan(4.5);
  });
});
