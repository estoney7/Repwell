// Accent colours. Each passes WCAG AA against the dark background (as text, 6.2:1 or
// more on cards) and with its dark ink on top (6.3:1 or more). Red and blue are left
// out because red means delete and blue marks supersets.
export type Accent = 'green' | 'cyan' | 'purple' | 'pink' | 'orange' | 'lime' | 'steel';

export const ACCENTS: { id: Accent; label: string; hex: string; rgb: string; ink: string }[] = [
  { id: 'green', label: 'Green', hex: '#4fc3a1', rgb: '79, 195, 161', ink: '#062a20' },
  { id: 'cyan', label: 'Cyan', hex: '#38c6e0', rgb: '56, 198, 224', ink: '#04252d' },
  { id: 'purple', label: 'Purple', hex: '#a78bfa', rgb: '167, 139, 250', ink: '#1c1240' },
  { id: 'pink', label: 'Pink', hex: '#f472b6', rgb: '244, 114, 182', ink: '#3a0b24' },
  { id: 'orange', label: 'Orange', hex: '#fb923c', rgb: '251, 146, 60', ink: '#351703' },
  { id: 'lime', label: 'Lime', hex: '#a3d94a', rgb: '163, 217, 74', ink: '#1b2a04' },
  { id: 'steel', label: 'Steel', hex: '#b8c4d2', rgb: '184, 196, 210', ink: '#151b23' }
];

export function accentOf(id: string | undefined) {
  return ACCENTS.find((a) => a.id === id) ?? ACCENTS[0];
}

/**
 * Apply the accent to the page, and keep a copy in local storage so the launch
 * animation (which runs before the database opens) starts in the same colour.
 */
export function applyAccent(id: string | undefined) {
  const a = accentOf(id);
  const r = document.documentElement.style;
  r.setProperty('--accent', a.hex);
  r.setProperty('--accent-rgb', a.rgb);
  r.setProperty('--accent-ink', a.ink);
  try {
    localStorage.setItem('rw-accent', JSON.stringify({ hex: a.hex, rgb: a.rgb, ink: a.ink }));
  } catch {
    /* private mode */
  }
}
