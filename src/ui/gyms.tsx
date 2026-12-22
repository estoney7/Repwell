import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, saveSettings } from '../lib/db';
import { newId, nowIso } from '../lib/ids';
import { formatWeight, fromDisplay, KG_PER_LB } from '../lib/calc';
import type { GymProfile, Unit } from '../lib/types';
import { NumberBox, Sheet, titleCase, useSettings, useUnsaved } from './common';
import { EQUIPMENT } from './exercisePicker';

export const STANDARD_PLATES: Record<Unit, number[]> = { kg: [25, 20, 15, 10, 5, 2.5, 1.25], lb: [45, 35, 25, 10, 5, 2.5] };

export function useActiveGym(): GymProfile | undefined {
  const { activeGymId } = useSettings();
  return useLiveQuery(() => (activeGymId ? db.gyms.get(activeGymId) : undefined), [activeGymId]);
}

/** Plate sizes in the display unit, rounded so lb plates stay 45, 25 and so on. */
export function platesInUnit(g: GymProfile | undefined, unit: Unit): number[] {
  if (!g || !g.platesKg.length) return STANDARD_PLATES[unit];
  return g.platesKg.map((kg) => Number(formatWeight(kg, unit))).sort((a, b) => b - a);
}

export function GymSelect({ compact = false }: { compact?: boolean }) {
  const gyms = useLiveQuery(() => db.gyms.orderBy('name').toArray(), []) ?? [];
  const { activeGymId } = useSettings();
  if (!gyms.length) return null;
  if (compact)
    return (
      <select className="pill-select" aria-label="Gym" value={activeGymId ?? ''} onChange={(e) => saveSettings({ activeGymId: e.target.value || null })}>
        <option value="">Any gym</option>
        {gyms.map((g) => (
          <option key={g.id} value={g.id}>{g.name}</option>
        ))}
      </select>
    );
  return (
    <label className="inline">
      Gym
      <select value={activeGymId ?? ''} onChange={(e) => saveSettings({ activeGymId: e.target.value || null })}>
        <option value="">No gym set</option>
        {gyms.map((g) => (
          <option key={g.id} value={g.id}>{g.name}</option>
        ))}
      </select>
    </label>
  );
}

export function GymsSection() {
  const gyms = useLiveQuery(() => db.gyms.orderBy('name').toArray(), []) ?? [];
  const { unit } = useSettings();
  const [editing, setEditing] = useState<GymProfile | null>(null);
  const blank = (): GymProfile => ({
    id: newId(),
    name: gyms.length ? 'New gym' : 'Home gym',
    equipment: [],
    barKg: unit === 'kg' ? 20 : 45 * KG_PER_LB,
    platesKg: STANDARD_PLATES[unit].map((p) => fromDisplay(p, unit)!),
    notes: '',
    createdAt: nowIso(),
    updatedAt: nowIso()
  });
  return (
    <>
      <h3>Gyms</h3>
      <div className="card">
        <GymSelect />
        {gyms.map((g) => (
          <button key={g.id} className="row" onClick={() => setEditing(structuredClone(g))}>
            <div className="grow">
              <div>{g.name}</div>
              <div className="muted small clamp">
                Bar {formatWeight(g.barKg, unit)} {unit} · {g.equipment.length ? g.equipment.map(titleCase).join(', ') : 'All equipment'}
              </div>
            </div>
          </button>
        ))}
        <button className="btn block" onClick={() => setEditing(blank())}>Add a gym</button>
        <p className="muted small">A gym profile sets the bar and plates for the plate calculator, and can limit the exercise list to the equipment that gym has. New workouts are tagged with the gym selected here.</p>
      </div>
      {editing && <GymEditor initial={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function GymEditor({ initial, onClose }: { initial: GymProfile; onClose: () => void }) {
  const { unit, activeGymId } = useSettings();
  const [g, setG] = useState(initial);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newPlate, setNewPlate] = useState<number | null>(null);
  const plates = platesInUnit(g, unit);
  const save = async () => {
    await db.gyms.put({ ...g, updatedAt: nowIso() });
    if (!activeGymId) await saveSettings({ activeGymId: g.id });
    onClose();
  };
  const toggleEq = (e: string) => setG({ ...g, equipment: g.equipment.includes(e) ? g.equipment.filter((x) => x !== e) : [...g.equipment, e] });
  const guard = useUnsaved(JSON.stringify(g) !== JSON.stringify(initial), () => void save(), onClose);
  return (
    <Sheet title="Gym" onClose={onClose} {...guard} actions={<button className="btn small primary" onClick={save}>Save</button>}>
      <label>
        Name
        <input value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} />
      </label>
      <label>
        Bar weight ({unit})
        <NumberBox label="Bar weight" value={Number(formatWeight(g.barKg, unit))} onChange={(v) => setG({ ...g, barKg: fromDisplay(v, unit) ?? 0 })} />
      </label>
      <fieldset>
        <legend>Plates available ({unit}), tap to remove</legend>
        <div className="chips wrap">
          {plates.map((p) => (
            <button key={p} className="chip on" onClick={() => setG({ ...g, platesKg: g.platesKg.filter((kg) => Number(formatWeight(kg, unit)) !== p) })}>
              {p}
            </button>
          ))}
        </div>
        <div className="two">
          <NumberBox label="New plate size" placeholder="Add size" value={newPlate} onChange={setNewPlate} />
          <button
            className="btn"
            disabled={!newPlate || newPlate <= 0}
            onClick={() => {
              setG({ ...g, platesKg: [...g.platesKg, fromDisplay(newPlate, unit)!] });
              setNewPlate(null);
            }}
          >
            Add plate
          </button>
        </div>
      </fieldset>
      <fieldset>
        <legend>Equipment here (leave all off to show everything)</legend>
        <div className="chips wrap">
          {EQUIPMENT.map((e) => (
            <button key={e} className={`chip ${g.equipment.includes(e) ? 'on' : ''}`} onClick={() => toggleEq(e)}>
              {titleCase(e)}
            </button>
          ))}
        </div>
      </fieldset>
      <label>
        Notes
        <textarea rows={3} value={g.notes} placeholder="Hours, machine settings, door code" onChange={(e) => setG({ ...g, notes: e.target.value })} />
      </label>
      {confirmDelete ? (
        <button
          className="btn block danger"
          onClick={async () => {
            await db.gyms.delete(g.id);
            if (activeGymId === g.id) await saveSettings({ activeGymId: null });
            onClose();
          }}
        >
          Yes, delete this gym
        </button>
      ) : (
        <button className="btn block danger-text" onClick={() => setConfirmDelete(true)}>Delete gym</button>
      )}
    </Sheet>
  );
}
