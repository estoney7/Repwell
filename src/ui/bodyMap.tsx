import { useMemo } from 'react';
import { titleCase } from './common';

/**
 * Front and back figure, shaded by how much each muscle was trained (2.48). Drawn as one
 * half per side and mirrored. x runs outward from the middle of the body, y down.
 * The names are the muscle names the exercise library uses.
 */
type Shape = [muscle: string, path: string];

const HEAD = 'M0,2 C6,2 8.6,6.5 8.2,13 C7.9,18.5 4.5,23.5 0,23.5 Z';
const BODY =
  'M0,21 L4.8,20 C4.8,26 6,29.5 12,31.5 C20,33 27,36 28.8,44 C30,51 29.8,57 31.2,64 C33.4,72 36.2,82 37.6,92 C39.8,96 40.6,102 38.6,107 C37,109.5 34.2,107.5 33.6,102 C33,98 33,95 32.4,92 C29.6,85 26.4,78 25,71 C23.6,65.5 22,61 21,57.5 C21,66 17.8,74 17,82 C16.8,88 20.4,94 21.6,102 C23.6,115 21.8,130 18.4,143 C17.6,148 19.8,155 18.8,163 C17.6,172 14.6,181 13.8,189 C13.8,193 17.4,196.5 16.4,199 L7,199 C6.6,194 7.8,190 7.4,185 C5.4,172 5.2,158 6.8,147 C4.8,134 3,121 1.2,110 L0,109 Z';

const FRONT: Shape[] = [
  ['neck', 'M0.7,24.5 L4,23 C4,26.5 4.6,28.5 6,30.2 L0.7,32.5 Z'],
  ['traps', 'M5.6,25.5 C7,29 10,31 15,32.4 C12,33.6 9,33.6 6.8,32.4 C5.6,30.6 5.3,28 5.6,25.5 Z'],
  ['shoulders', 'M16.5,33 C23,33.4 27.6,37 28,44.5 C28.2,47.5 28,49 27.6,50.4 C24.4,49.8 21.4,46.6 19.4,42.6 C17.8,39.4 16.6,36.4 16.5,33 Z'],
  ['chest', 'M0.7,36 C5.4,33.8 12,33.6 15.4,34.6 C16,38.6 18.4,43.4 20.8,46.6 C20,52 15.4,56 9.4,55.8 C5.4,55.6 1.8,54 0.7,51 Z'],
  ['biceps', 'M21.6,48.6 C23.6,50.8 26,52 28.2,52.2 C29.4,57.6 30,62.6 29.8,67.4 C28,69 26.2,68.4 25.2,66 C23.6,60.6 21.8,54.8 21.6,48.6 Z'],
  ['forearms', 'M26,70.4 C27.8,71.4 29.8,70.6 30.8,68.8 C33,75.8 35.4,83.6 36.4,91.4 L33.4,92 C30.4,84.6 27.4,77.6 26,70.4 Z'],
  ['abdominals', 'M0.7,58 L7.4,58.4 C8.6,58.6 9,59.4 8.8,60.6 L8.4,64.6 L0.7,64.6 Z M0.7,66 L8.3,66 L8,72.4 L0.7,72.4 Z M0.7,73.8 L7.9,73.8 L7.7,80.4 L0.7,80.4 Z M0.7,81.8 L7.6,81.8 C7.4,89 4.8,97 0.7,103.4 Z M10.4,58.6 C14,58 17.6,56.4 19.6,54 C19.6,63 16.6,72.6 15.8,81.6 C15.8,85.6 17,89.6 18.4,93.4 C13.6,91.6 10,87.6 9.4,82 C9.2,74 10.2,66 10.4,58.6 Z'],
  ['abductors', 'M17,94.6 L19.4,96 C21.4,104 22,113 20.8,121.4 C18.6,113 17,104 17,94.6 Z'],
  ['adductors', 'M1.6,107.4 C4.8,109.6 7,113.4 7.6,119 C8,125 7.2,130 6,134.4 C4.2,125.6 2.6,116.6 1.6,107.4 Z'],
  ['quadriceps', 'M3.4,102.4 C7.4,97.6 12,95.4 15.6,95 C15.8,105.6 17.8,115.4 20.2,124 C19.4,130.4 18,136 16.6,141 C14.4,143.6 10.4,143.6 8.2,141 C7.6,136.6 9.4,129.6 9.2,121.6 C8.8,113.4 6.6,107 3.4,102.4 Z'],
  ['calves', 'M16.8,148 C18.6,154.6 18.2,163 15.6,171 C14.6,174 13.8,177 13.2,180 C12.2,170 13.4,156.6 16.8,148 Z M7.8,149.4 C9.6,156 9.8,166 9.2,176 C7,167 6.6,157.6 7.8,149.4 Z'],
];

const BACK: Shape[] = [
  ['neck', 'M0.7,22.6 L4,22 C4.2,24.6 4.6,26.2 5.4,27.6 L0.7,27.6 Z'],
  ['traps', 'M0.7,29 L6.2,28.8 C8.6,31 12,32.2 16,33 C12.4,35.4 9.4,38.6 7.8,43 C6.2,48.4 3.6,54.6 0.7,60 Z'],
  ['shoulders', 'M17,34.2 C23.4,33.8 27.8,37.4 28.2,44.8 C28.2,47.4 28,49 27.6,50.4 C24,48.8 20.6,45.6 17.6,42.2 C15,40.6 13,39.8 11.6,39.6 C12.8,37 14.8,35.2 17,34.2 Z'],
  ['middle back', 'M9.8,41.2 C13,41.4 16,43 18.4,45.6 C19.4,47.2 20,49 20.2,50.8 C15.6,50 10.4,51.4 6,54.6 C7.8,50.4 8.8,45.6 9.8,41.2 Z'],
  ['triceps', 'M21.4,49 C23.6,51 26,52.2 28.2,52.4 C29.4,57.6 30,62.6 29.8,67.4 C28,69 26.2,68.4 25.2,66 C23.6,60.6 21.8,55 21.4,49 Z'],
  ['forearms', 'M26,70.4 C27.8,71.4 29.8,70.6 30.8,68.8 C33,75.8 35.4,83.6 36.4,91.4 L33.4,92 C30.4,84.6 27.4,77.6 26,70.4 Z'],
  ['lats', 'M20.2,52.4 C20.4,60.6 17.4,69 16.2,77 C11.4,76.4 6.4,73 3,67.4 C2.8,63.6 4,59.6 6,56.8 C10.4,53 15.6,51.6 20.2,52.4 Z'],
  ['lower back', 'M0.7,65.4 C4.2,72.6 9.6,77.4 16,78.6 C15.8,82.6 16.4,86.2 17.8,89.6 C11.8,89.4 5.6,91.6 0.7,96 Z'],
  ['glutes', 'M0.7,98 C5.2,92.8 12.4,90.6 18.4,91.4 C20.8,97.6 21.8,104.4 21,111 C16.4,116.6 7,117.4 0.7,112.4 Z'],
  ['abductors', 'M22,103 C22.6,109 22.4,115.6 21.4,121.6 C20.6,119 20.6,116.6 21.2,113.4 Z'],
  ['adductors', 'M1.6,115.4 C3.2,116.4 4.6,117 6,117.2 C6.2,123.6 6.4,129.6 6.2,135 C4.4,128.6 2.8,122 1.6,115.4 Z'],
  ['hamstrings', 'M7.4,117.6 C12,117.8 16.6,116.6 20,114 C21,123.6 19.6,133.4 17.4,142.4 C15,140.6 10.6,140.6 8.2,142.8 C7.6,134.6 7.6,126 7.4,117.6 Z'],
  ['calves', 'M7.6,148.6 C9.6,145.4 15.4,145.2 17.6,148 C19.4,155 18.4,163.6 14.8,171.4 C13.6,173.4 10.4,173.4 9.2,171.4 C7,164 6.4,156 7.6,148.6 Z'],
];

/** Every muscle the map can shade. */
export const MAPPED = new Set([...FRONT, ...BACK].map(([m]) => m));

/** Four steps of shading, from the most trained muscle down. 0 = not trained. */
export function shade(v: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (v <= 0 || max <= 0) return 0;
  const r = v / max;
  return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.25 ? 2 : 1;
}

function Figure({ shapes, values, max, selected, onPick }: { shapes: Shape[]; values: Map<string, number>; max: number; selected?: string | null; onPick?: (m: string) => void }) {
  const half = (
    <>
      <path d={HEAD} className="bm-body" />
      <path d={BODY} className="bm-body" />
      {shapes.map(([m, d]) => (
        <path key={m} d={d} className={`bm-m l${shade(values.get(m) ?? 0, max)} ${selected === m ? 'sel' : ''}`} onClick={onPick ? () => onPick(m) : undefined} />
      ))}
    </>
  );
  return (
    <svg viewBox="-42 0 84 201" aria-hidden="true">
      <g>{half}</g>
      <g transform="scale(-1 1)">{half}</g>
    </svg>
  );
}

export function BodyMap({ values, selected, onPick, className = '', label }: { values: Map<string, number>; selected?: string | null; onPick?: (m: string) => void; className?: string; label?: string }) {
  const max = Math.max(0, ...values.values());
  const text = useMemo(() => {
    const top = [...values].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([m]) => titleCase(m));
    return `${label ?? 'Muscles trained'}: ${top.length ? `mostly ${top.join(', ')}` : 'none yet'}`;
  }, [values, label]);
  return (
    <div className={`body-map ${onPick ? 'can-pick' : ''} ${className}`} role="img" aria-label={text}>
      <Figure shapes={FRONT} values={values} max={max} selected={selected} onPick={onPick} />
      <Figure shapes={BACK} values={values} max={max} selected={selected} onPick={onPick} />
    </div>
  );
}
