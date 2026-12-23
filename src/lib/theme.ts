// Accent colours. Each passes WCAG AA against the dark background (as text, 6.2:1 or
// more on cards, red 5.1:1) and with its dark ink on top (5.6:1 or more). With a blue
// accent, supersets switch from blue to violet so the two never look the same.
export type Accent = 'green' | 'teal' | 'cyan' | 'blue' | 'indigo' | 'purple' | 'magenta' | 'pink' | 'red' | 'orange' | 'copper' | 'gold' | 'lime' | 'steel' | 'white';

export const ACCENTS: { id: Accent; label: string; hex: string; rgb: string; ink: string }[] = [
  { id: 'green', label: 'Green', hex: '#4fc3a1', rgb: '79, 195, 161', ink: '#062a20' },
  { id: 'teal', label: 'Teal', hex: '#2dd4bf', rgb: '45, 212, 191', ink: '#032a25' },
  { id: 'cyan', label: 'Cyan', hex: '#38c6e0', rgb: '56, 198, 224', ink: '#04252d' },
  { id: 'blue', label: 'Blue', hex: '#5b9dff', rgb: '91, 157, 255', ink: '#06142e' },
  { id: 'indigo', label: 'Indigo', hex: '#8b93ff', rgb: '139, 147, 255', ink: '#0f1240' },
  { id: 'purple', label: 'Purple', hex: '#a78bfa', rgb: '167, 139, 250', ink: '#1c1240' },
  { id: 'magenta', label: 'Magenta', hex: '#e879f9', rgb: '232, 121, 249', ink: '#300a36' },
  { id: 'pink', label: 'Pink', hex: '#f472b6', rgb: '244, 114, 182', ink: '#3a0b24' },
  { id: 'red', label: 'Red', hex: '#ff4a4a', rgb: '255, 74, 74', ink: '#2a0303' },
  { id: 'orange', label: 'Orange', hex: '#fb923c', rgb: '251, 146, 60', ink: '#351703' },
  { id: 'copper', label: 'Copper', hex: '#e08a5a', rgb: '224, 138, 90', ink: '#2a1206' },
  { id: 'gold', label: 'Gold', hex: '#f5c542', rgb: '245, 197, 66', ink: '#2a1f00' },
  { id: 'lime', label: 'Lime', hex: '#a3d94a', rgb: '163, 217, 74', ink: '#1b2a04' },
  { id: 'steel', label: 'Steel', hex: '#b8c4d2', rgb: '184, 196, 210', ink: '#151b23' },
  { id: 'white', label: 'White', hex: '#f2f4f7', rgb: '242, 244, 247', ink: '#14181d' }
];

export function accentOf(id: string | undefined) {
  return ACCENTS.find((a) => a.id === id) ?? ACCENTS[0];
}

/**
 * Apply the accent to the page, and keep a copy in local storage so the launch
 * animation (which runs before the database opens) starts in the same colour.
 */
export type Theme = 'dark' | 'black' | 'light';
export const THEMES: { id: Theme; label: string }[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'black', label: 'True black' },
  { id: 'light', label: 'Light' }
];
const BG: Record<Theme, string> = { dark: '#0b0d10', black: '#000000', light: '#eef1f5' };

/** On a light screen the accent is deepened (mixed with black) so text in it reads on white, with white ink on buttons. */
export function deepen(rgb: string, keep = 0.55): { hex: string; rgb: string } {
  const v = rgb.split(',').map((x) => Math.round(Number(x) * keep));
  return { hex: '#' + v.map((x) => x.toString(16).padStart(2, '0')).join(''), rgb: v.join(', ') };
}

export function applyAccent(id: string | undefined, theme: Theme = 'dark') {
  const base = accentOf(id);
  // Pale accents need more darkening to read on white.
  const keep = base.id === 'white' || base.id === 'steel' || base.id === 'gold' || base.id === 'lime' ? 0.42 : 0.55;
  const a = theme === 'light' ? { ...base, ...deepen(base.rgb, keep), ink: '#ffffff' } : base;
  const root = document.documentElement;
  const r = root.style;
  root.dataset.theme = theme;
  r.setProperty('--accent', a.hex);
  r.setProperty('--accent-rgb', a.rgb);
  r.setProperty('--accent-ink', a.ink);
  if (base.id === 'blue' || base.id === 'indigo') r.setProperty('--ss', theme === 'light' ? '#8a3fd1' : '#c084fc');
  else r.removeProperty('--ss');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BG[theme]);
  try {
    localStorage.setItem('rw-accent', JSON.stringify({ hex: a.hex, rgb: a.rgb, ink: a.ink, theme }));
  } catch {
    /* private mode */
  }
}
