import { rirLabel, rpeFromRir } from '../lib/calc';
import type { SetType } from '../lib/types';

/** RIR choices; 4 stands for 4 or more. Stored as RPE (10 - RIR). */
const RIR_OPTIONS = [0, 1, 2, 3, 4];

export const SET_TYPES: SetType[] = ['normal', 'warmup', 'drop', 'failure'];
export const TYPE_LABEL: Record<SetType, string> = { normal: '', warmup: 'W', drop: 'D', failure: 'F' };
export const nextType = (t: SetType) => SET_TYPES[(SET_TYPES.indexOf(t) + 1) % SET_TYPES.length];

export function RirSelect({ rpe, label, onChange }: { rpe: number | null; label: string; onChange: (rpe: number | null) => void }) {
  return (
    <select className="rpe" aria-label={label} value={rpe ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">-</option>
      {/* An older half point value (e.g. RPE 8.5 = RIR 1.5) stays selectable as it was. */}
      {rpe != null && !RIR_OPTIONS.some((r) => rpeFromRir(r) === rpe) && <option value={rpe}>{rirLabel(rpe)}</option>}
      {RIR_OPTIONS.map((r) => (
        <option key={r} value={rpeFromRir(r)!}>{r === 4 ? '4+' : r}</option>
      ))}
    </select>
  );
}
