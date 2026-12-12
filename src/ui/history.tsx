import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { formatDuration, formatWeight, fromDisplay, prsInWorkout, toDisplay, workoutSetCount, workoutVolumeKg } from '../lib/calc';
import { nowIso } from '../lib/ids';
import { templateFromWorkout } from '../lib/workouts';
import type { Workout } from '../lib/types';
import { MuscleVolume } from './volume';
import { Progress } from './progress';
import { SendToHealthButton } from './health';
import { exerciseName, fmtDate, fmtTime, Icon, NumberBox, plural, Sheet, useExercises, useSettings } from './common';

export function HistoryScreen() {
  const loaded = useLiveQuery(() => db.workouts.orderBy('startedAt').reverse().filter((w) => w.endedAt != null).toArray(), []);
  const workouts = loaded ?? [];
  const { byId } = useExercises();
  const { unit } = useSettings();
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<'workouts' | 'progress' | 'muscles'>('workouts');
  const openW = workouts.find((w) => w.id === open);
  let lastMonth = '';
  return (
    <section>
      <header className="screen-head">
        <h1>History</h1>
      </header>
      <div className="seg">
        <button className={view === 'workouts' ? 'on' : ''} onClick={() => setView('workouts')}>Workouts</button>
        <button className={view === 'progress' ? 'on' : ''} onClick={() => setView('progress')}>Progress</button>
        <button className={view === 'muscles' ? 'on' : ''} onClick={() => setView('muscles')}>Muscles</button>
      </div>
      {view === 'muscles' ? <MuscleVolume workouts={workouts} /> : view === 'progress' ? <Progress workouts={workouts} /> : <>
      {loaded && workouts.length === 0 && <p className="muted">Finished workouts show up here.</p>}
      <ul className="list">
        {workouts.map((w) => {
          const month = fmtDate(w.startedAt, { month: 'long', year: 'numeric' });
          const showMonth = month !== lastMonth;
          lastMonth = month;
          return (
            <li key={w.id}>
              {showMonth && <h3 className="month">{month}</h3>}
              <button className="row" onClick={() => setOpen(w.id)}>
                <div className="grow">
                  <div>{w.name}</div>
                  <div className="muted small">
                    {fmtDate(w.startedAt)} · {formatDuration(new Date(w.endedAt!).getTime() - new Date(w.startedAt).getTime())} · {plural(workoutSetCount(w), 'set')} ·{' '}
                    {formatWeight(workoutVolumeKg(w), unit)} {unit}
                  </div>
                  <div className="muted small clamp">{w.entries.map((e) => exerciseName(byId, e.exerciseId)).join(', ')}</div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
      </>}
      {openW && <WorkoutDetail w={openW} all={workouts} onClose={() => setOpen(null)} />}
    </section>
  );
}

function WorkoutDetail({ w, all, onClose }: { w: Workout; all: Workout[]; onClose: () => void }) {
  const { byId } = useExercises();
  const { unit } = useSettings();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Workout>(w);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [msg, setMsg] = useState('');
  const prs = prsInWorkout(w, all);
  const view = editing ? draft : w;

  const save = async () => {
    const entries = draft.entries.map((e) => ({ ...e, sets: e.sets.filter((s) => s.reps != null || s.weightKg != null) })).filter((e) => e.sets.length);
    await db.workouts.put({ ...draft, entries, updatedAt: nowIso() });
    setEditing(false);
  };

  return (
    <Sheet
      title={view.name}
      onClose={onClose}
      actions={
        editing ? (
          <button className="btn small primary" onClick={save}>Save</button>
        ) : (
          <button className="btn small" onClick={() => { setDraft(structuredClone(w)); setEditing(true); }}>Edit</button>
        )
      }
    >
      <p className="muted">
        {fmtDate(w.startedAt, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}, {fmtTime(w.startedAt)} ·{' '}
        {formatDuration(new Date(w.endedAt!).getTime() - new Date(w.startedAt).getTime())}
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
                {s.rpe != null && <span className="muted">RPE {s.rpe}</span>}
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
          <SendToHealthButton w={w} />
          {confirmDelete ? (
            <button
              className="btn block danger"
              onClick={async () => {
                await db.workouts.delete(w.id);
                onClose();
              }}
            >
              Yes, delete this workout
            </button>
          ) : (
            <button className="btn block danger-text" onClick={() => setConfirmDelete(true)}>
              Delete workout
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}
