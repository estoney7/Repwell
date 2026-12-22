import { useState } from 'react';
import { db } from '../lib/db';
import { formatDuration, formatWeight, fromDisplay, prsInWorkout, toDisplay, rirLabel } from '../lib/calc';
import { knownMs } from '../lib/duration';
import { nowIso } from '../lib/ids';
import { templateFromWorkout } from '../lib/workouts';
import type { Workout } from '../lib/types';
import { SendToHealthButton } from './health';
import { offerUndo } from '../lib/undo';
import { exerciseName, fmtDate, fmtTime, Icon, NumberBox, Sheet, useExercises, useSettings, useUnsaved } from './common';

export function WorkoutDetail({ w, all, onClose }: { w: Workout; all: Workout[]; onClose: () => void }) {
  const { byId } = useExercises();
  const { unit } = useSettings();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Workout>(w);
  const [msg, setMsg] = useState('');
  const prs = prsInWorkout(w, all);
  const view = editing ? draft : w;

  const save = async () => {
    const entries = draft.entries.map((e) => ({ ...e, sets: e.sets.filter((s) => s.reps != null || s.weightKg != null) })).filter((e) => e.sets.length);
    await db.workouts.put({ ...draft, entries, updatedAt: nowIso() });
    setEditing(false);
  };

  const guard = useUnsaved(editing && JSON.stringify(draft) !== JSON.stringify(w), () => void save(), onClose);
  const ms = knownMs(w);
  return (
    <Sheet
      title={view.name}
      onClose={onClose}
      {...guard}
      actions={
        editing ? (
          <button className="btn small primary" onClick={save}>Save</button>
        ) : (
          <button className="btn small" onClick={() => { setDraft(structuredClone(w)); setEditing(true); }}>Edit</button>
        )
      }
    >
      <p className="muted">
        {fmtDate(w.startedAt, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
        {ms != null && `, ${fmtTime(w.startedAt)} · ${formatDuration(ms)}`}
      </p>
      {editing && (
        <label>
          Name
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
      )}
      {view.entries.map((e, ei) => (
        <div key={e.id} className={`card ${e.supersetId ? 'superset' : ''}`}>
          <strong>{exerciseName(byId, e.exerciseId)}</strong>
          {e.notes && <p className="muted small">{e.notes}</p>}
          {e.sets.map((s, si) =>
            editing ? (
              <div key={s.id} className="set-line edit">
                <span className="muted">{si + 1}</span>
                <NumberBox
                  label="Weight"
                  value={toDisplay(s.weightKg, unit)}
                  onChange={(v) => setDraft((d) => { const c = structuredClone(d); c.entries[ei].sets[si].weightKg = fromDisplay(v, unit); return c; })}
                />
                <span className="muted">{unit} x</span>
                <NumberBox
                  label="Reps"
                  value={s.reps}
                  onChange={(v) => setDraft((d) => { const c = structuredClone(d); c.entries[ei].sets[si].reps = v == null ? null : Math.round(v); return c; })}
                />
                <button
                  className="icon-btn"
                  aria-label="Delete set"
                  onClick={() => setDraft((d) => { const c = structuredClone(d); c.entries[ei].sets.splice(si, 1); return c; })}
                >
                  <Icon name="trash" size={18} />
                </button>
              </div>
            ) : (
              <div key={s.id} className="set-line">
                <span className="muted">{s.type === 'warmup' ? 'W' : s.type === 'drop' ? 'D' : s.type === 'failure' ? 'F' : si + 1}</span>
                <span>{s.weightKg != null ? `${formatWeight(s.weightKg, unit)} ${unit}` : 'Body weight'} x {s.reps ?? 0}</span>
                {s.rpe != null && <span className="muted">RIR {rirLabel(s.rpe)}</span>}
                {prs.has(s.id) && <span className="pr-line inline"><Icon name="trophy" size={14} /> PR</span>}
              </div>
            )
          )}
        </div>
      ))}
      {w.notes && !editing && <p>{w.notes}</p>}
      {!editing && (
        <>
          <button
            className="btn block"
            onClick={async () => {
              await templateFromWorkout(w, w.name);
              setMsg('Saved as a template.');
            }}
          >
            Save as template
          </button>
          {msg && <p className="muted small">{msg}</p>}
          {ms != null && <SendToHealthButton w={w} />}
          <button
            className="btn block danger-text"
            onClick={async () => {
              const copy = structuredClone(w);
              await db.workouts.delete(w.id);
              onClose();
              offerUndo(`${w.name} deleted`, () => void db.workouts.put(copy), 10000);
            }}
          >
            Delete workout
          </button>
        </>
      )}
    </Sheet>
  );
}
