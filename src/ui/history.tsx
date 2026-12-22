import { useState } from 'react';
import { db } from '../lib/db';
import { formatDuration, formatWeight, fromDisplay, prsInWorkout, rirLabel } from '../lib/calc';
import { knownMs } from '../lib/duration';
import { newId, nowIso } from '../lib/ids';
import { loadLibrary } from '../lib/library';
import { guessTimed, loggedAsTimed, setText, setTimed } from '../lib/timed';
import { moveWorkout } from '../lib/times';
import { blankSet, templateFromWorkout } from '../lib/workouts';
import type { LoggedSet, Workout, WorkoutEntry } from '../lib/types';
import { SendToHealthButton } from './health';
import { offerUndo } from '../lib/undo';
import { exerciseName, fmtDate, fmtTime, Icon, NumberBox, plural, Sheet, useExercises, useSettings, useUnsaved } from './common';
import { ExercisePicker } from './exercisePicker';
import { nextType, RirSelect, TYPE_LABEL } from './rir';
import { TimesEditor } from './times';

/** W, D or F, or the number of a normal set counted without the others. */
const setLabel = (sets: LoggedSet[], i: number) => TYPE_LABEL[sets[i].type] || String(sets.slice(0, i + 1).filter((s) => s.type === 'normal').length);

const filled = (s: LoggedSet) => s.reps != null || s.weightKg != null || s.sec != null;

/** The edited workout as it should be stored: empty sets and exercises left out, moved to its new times. */
export function finishEdit(draft: Workout, times?: { startedAt: string; endedAt: string } | null): Workout {
  const entries = draft.entries.map((e) => ({ ...e, sets: e.sets.filter(filled) })).filter((e) => e.sets.length);
  let next: Workout = { ...draft, entries, name: draft.name.trim() || 'Workout', updatedAt: nowIso() };
  if (times) {
    let { endedAt } = times;
    // An imported workout of exactly 60 min is read as "length not known" (see knownMs), so
    // an hour typed in by hand is stored one second longer.
    if (new Date(endedAt).getTime() - new Date(times.startedAt).getTime() === 3600_000) endedAt = new Date(new Date(endedAt).getTime() + 1000).toISOString();
    next = moveWorkout(next, times.startedAt, endedAt);
  }
  return next;
}

export function WorkoutDetail({ w, all, onClose }: { w: Workout; all: Workout[]; onClose: () => void }) {
  const { byId } = useExercises();
  const { unit } = useSettings();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Workout>(w);
  // Undefined until the date or a time is touched; null while what is typed cannot be used.
  const [times, setTimes] = useState<{ startedAt: string; endedAt: string } | null | undefined>(undefined);
  const [picking, setPicking] = useState(false);
  const [msg, setMsg] = useState('');
  const prs = prsInWorkout(w, all);
  const ms = knownMs(w);
  const canSave = times !== null && draft.entries.some((e) => e.sets.some(filled));

  const edit = (fn: (d: Workout) => void) =>
    setDraft((p) => {
      const d = structuredClone(p);
      fn(d);
      return d;
    });
  const save = async () => {
    if (!canSave) return;
    await db.workouts.put(finishEdit(draft, times));
    setEditing(false);
  };
  const addExercises = async (ids: string[]) => {
    const library = await loadLibrary();
    edit((d) => {
      for (const exerciseId of ids) {
        const timed = guessTimed(byId.get(exerciseId) ?? library.find((e) => e.id === exerciseId));
        d.entries.push({ id: newId(), exerciseId, restSec: 0, supersetId: null, notes: '', ...(timed ? { timed: true } : {}), sets: [{ ...blankSet(), done: true }] });
      }
    });
    setPicking(false);
  };

  const guard = useUnsaved(editing && (times !== undefined || JSON.stringify(draft) !== JSON.stringify(w)), () => void save(), onClose);
  return (
    <Sheet
      title={editing ? draft.name : w.name}
      onClose={onClose}
      {...guard}
      actions={
        editing ? (
          <button className="btn small primary" disabled={!canSave} onClick={save}>Save</button>
        ) : (
          <button className="btn small" onClick={() => { setDraft(structuredClone(w)); setTimes(undefined); setEditing(true); }}>Edit</button>
        )
      }
    >
      {editing ? (
        <>
          <label>
            Name
            <input value={draft.name} onChange={(e) => edit((d) => void (d.name = e.target.value))} />
          </label>
          <TimesEditor startedAt={w.startedAt} endedAt={ms != null ? w.endedAt : null} onChange={setTimes} />
          {draft.entries.map((e, ei) => (
            <EntryEditor
              key={e.id}
              entry={e}
              name={exerciseName(byId, e.exerciseId)}
              onChange={(fn) => edit((d) => fn(d.entries[ei]))}
              onRemove={() => {
                edit((d) => void d.entries.splice(ei, 1));
                offerUndo(`${exerciseName(byId, e.exerciseId)} removed`, () => edit((d) => void d.entries.splice(Math.min(ei, d.entries.length), 0, e)));
              }}
            />
          ))}
          <button className="btn block" onClick={() => setPicking(true)}>
            <Icon name="plus" size={18} /> Add exercises
          </button>
          <label>
            Workout notes
            <textarea rows={2} value={draft.notes} onChange={(e) => edit((d) => void (d.notes = e.target.value))} />
          </label>
          <p className="muted small">Empty sets are left out when you save. Records, charts and next time's numbers follow your changes.</p>
        </>
      ) : (
        <>
          <p className="muted">
            {fmtDate(w.startedAt, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            {ms != null && `, ${fmtTime(w.startedAt)} · ${formatDuration(ms)}`}
          </p>
          {w.entries.map((e) => (
            <div key={e.id} className={`card ${e.supersetId ? 'superset' : ''}`}>
              <strong>{exerciseName(byId, e.exerciseId)}</strong>
              {e.notes && <p className="muted small">{e.notes}</p>}
              {e.sets.map((s, si) => (
                <div key={s.id} className="set-line">
                  <span className="muted">{setLabel(e.sets, si)}</span>
                  <span>{setText(s, unit, { bw: 'Body weight' })}</span>
                  {s.rpe != null && <span className="muted">RIR {rirLabel(s.rpe)}</span>}
                  {prs.has(s.id) && <span className="pr-line inline"><Icon name="trophy" size={14} /> PR</span>}
                </div>
              ))}
            </div>
          ))}
          {w.notes && <p>{w.notes}</p>}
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
      {picking && <ExercisePicker title="Add exercises" onPick={(ids) => void addExercises(ids)} onClose={() => setPicking(false)} />}
    </Sheet>
  );
}

/** One exercise of a past workout, open for changes: sets, set types, RIR and notes. */
function EntryEditor({ entry, name, onChange, onRemove }: { entry: WorkoutEntry; name: string; onChange: (fn: (e: WorkoutEntry) => void) => void; onRemove: () => void }) {
  const { unit } = useSettings();
  const timed = loggedAsTimed(entry) ?? false;
  return (
    <div className="card">
      <div className="hist-head">
        <strong className="grow">{name}</strong>
        <button className="icon-btn" aria-label={`Remove ${name}`} onClick={onRemove}>
          <Icon name="trash" size={18} />
        </button>
      </div>
      <div className="set-grid hist head">
        <span>Set</span>
        <span>{unit}</span>
        <span>{timed ? 'Seconds' : 'Reps'}</span>
        <span>RIR</span>
        <span />
      </div>
      {entry.sets.map((s, i) => (
          <div key={s.id} className="set-grid hist">
            <button className={`set-type t-${s.type}`} aria-label={`Set ${i + 1} type ${s.type}, tap to change`} onClick={() => onChange((e) => void (e.sets[i].type = nextType(s.type)))}>
              {setLabel(entry.sets, i)}
            </button>
            <NumberBox
              label={`Set ${i + 1} weight`}
              placeholder="BW"
              value={s.weightKg == null ? null : Number(formatWeight(s.weightKg, unit))}
              onChange={(v) => onChange((e) => void (e.sets[i].weightKg = fromDisplay(v, unit)))}
            />
            {timed ? (
              <NumberBox label={`Set ${i + 1} seconds`} value={s.sec ?? null} onChange={(v) => onChange((e) => { e.sets[i].sec = v == null ? null : Math.round(v); e.sets[i].reps = null; })} />
            ) : (
              <NumberBox label={`Set ${i + 1} reps`} value={s.reps} onChange={(v) => onChange((e) => void (e.sets[i].reps = v == null ? null : Math.round(v)))} />
            )}
            <RirSelect rpe={s.rpe} label={`Set ${i + 1} reps in reserve`} onChange={(v) => onChange((e) => void (e.sets[i].rpe = v))} />
            <button className="icon-btn" aria-label={`Delete set ${i + 1}`} onClick={() => onChange((e) => void e.sets.splice(i, 1))}>
              <Icon name="trash" size={18} />
            </button>
          </div>
      ))}
      <div className="entry-foot">
        <button className="link" onClick={() => onChange((e) => void e.sets.push({ ...blankSet(e.sets[e.sets.length - 1]), done: true }))}>
          <Icon name="plus" size={16} /> Add set
        </button>
        <button
          className="link muted"
          onClick={() => onChange((e) => { setTimed(e, !timed); })}
        >
          {timed ? 'Count in reps' : 'Count in seconds'}
        </button>
      </div>
      <input className="target-input" aria-label={`Notes for ${name}`} placeholder="Notes" value={entry.notes} onChange={(e) => onChange((d) => void (d.notes = e.target.value))} />
      {!entry.sets.length && <p className="muted small">{plural(0, 'set')}, so this exercise is left out when you save.</p>}
    </div>
  );
}
