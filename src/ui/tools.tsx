import { useState } from 'react';
import { epley1RM, formatWeight, platesPerSide } from '../lib/calc';
import { platesInUnit, useActiveGym } from './gyms';
import { NumberBox, Sheet, useSettings } from './common';

/** Bar and plates of the gym in use, in the display unit. */
export function useBarAndPlates() {
  const { unit } = useSettings();
  const gym = useActiveGym();
  const bar = gym ? Number(formatWeight(gym.barKg, unit)) : unit === 'kg' ? 20 : 45;
  return { bar, plates: platesInUnit(gym, unit), gym, unit };
}

/** Short plate list for one side, e.g. "45 + 25", or null when it does not apply. */
export function plateLine(target: number | null, bar: number, plates: number[]): string | null {
  if (target == null || target <= 0) return null;
  if (target <= bar) return 'Just the bar';
  const r = platesPerSide(target, bar, plates);
  return r.plates.join(' + ') + (r.remainder > 0 ? ` (${Math.round(r.remainder * 100) / 100} short)` : '');
}

export function PlateBody({ initial }: { initial?: number | null }) {
  const { bar: gymBar, plates, gym, unit } = useBarAndPlates();
  const [target, setTarget] = useState<number | null>(initial ?? (unit === 'kg' ? 100 : 225));
  const [barOverride, setBar] = useState<number | null | undefined>(undefined);
  const bar = barOverride !== undefined ? barOverride : gymBar;
  const r = platesPerSide(target ?? 0, bar ?? 0, plates);
  return (
    <>
      <div className="two">
        <label>Target ({unit})<NumberBox label="Target" value={target} onChange={setTarget} /></label>
        <label>Bar ({unit})<NumberBox label="Bar" value={bar} onChange={setBar} /></label>
      </div>
      <p className="big-text">{r.plates.length ? r.plates.join(' + ') : 'Just the bar'}</p>
      <p className="muted">on each side</p>
      {r.remainder > 0 && <p className="warn small">{r.remainder} {unit} cannot be made with the plates available.</p>}
      <p className="muted small">Plates: {plates.join(', ')} {unit}{gym ? ` (${gym.name})` : ' (standard set; add a gym in Settings to change)'}.</p>
    </>
  );
}

export function OneRmBody({ initialWeight, initialReps }: { initialWeight?: number | null; initialReps?: number | null }) {
  const { unit } = useSettings();
  const [w, setW] = useState<number | null>(initialWeight ?? null);
  const [reps, setReps] = useState<number | null>(initialReps ?? 5);
  const e = epley1RM(w, reps);
  return (
    <>
      <div className="two">
        <label>Weight ({unit})<NumberBox label="Weight" value={w} onChange={setW} /></label>
        <label>Reps<NumberBox label="Reps" value={reps} onChange={setReps} /></label>
      </div>
      {e != null && (
        <>
          <p className="big-text">{Math.round(e)} {unit}</p>
          <table className="pct">
            <tbody>
              {[95, 90, 85, 80, 75, 70, 65].map((p) => (
                <tr key={p}><td>{p}%</td><td>{Math.round((e * p) / 100)} {unit}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p className="muted small">Epley formula: weight x (1 + reps / 30). Less reliable above about 12 reps.</p>
    </>
  );
}

export function PlateCalc({ onClose, initial }: { onClose: () => void; initial?: number | null }) {
  return <Sheet title="Plate calculator" onClose={onClose}><PlateBody initial={initial} /></Sheet>;
}

export function OneRmCalc({ onClose, initialWeight, initialReps }: { onClose: () => void; initialWeight?: number | null; initialReps?: number | null }) {
  return <Sheet title="One rep max" onClose={onClose}><OneRmBody initialWeight={initialWeight} initialReps={initialReps} /></Sheet>;
}

/** Both calculators in one sheet, opened from the workout screen. */
export function ToolsSheet({ onClose, weight, reps }: { onClose: () => void; weight?: number | null; reps?: number | null }) {
  const [tab, setTab] = useState<'plates' | '1rm'>('plates');
  return (
    <Sheet title="Tools" onClose={onClose}>
      <div className="seg">
        <button className={tab === 'plates' ? 'on' : ''} onClick={() => setTab('plates')}>Plates</button>
        <button className={tab === '1rm' ? 'on' : ''} onClick={() => setTab('1rm')}>One rep max</button>
      </div>
      {tab === 'plates' ? <PlateBody initial={weight} /> : <OneRmBody initialWeight={weight} initialReps={reps} />}
    </Sheet>
  );
}
