import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSettings } from '../lib/db';
import { nowIso } from '../lib/ids';
import { formatClock, formatDuration, formatWeight, fromDisplay, prsInWorkout, toDisplay, workoutSetCount, workoutVolumeKg, type PRKind } from '../lib/calc';
import { startRest, stopRest, unlockAudio } from '../lib/timer';
import type { LoggedSet, SetType, Template, Workout, WorkoutEntry } from '../lib/types';
import {
  activeWorkout,
  blankSet,
  discardWorkout,
  finishWorkout,
  lastEntryFor,
  makeEntry,
  nextInProgram,
  restAfterSet,
  saveWorkout,
  startWorkout,
  templateFromWorkout,
  toggleSupersetWithNext
} from '../lib/workouts';
import { exerciseName, fmtDate, Icon, NumberBox, plural, Sheet, useExercises, useNow, useSettings } from './common';
import { ExercisePicker } from './exercisePicker';
import { ExerciseDetail } from './exercises';
import { GymSelect } from './gyms';
import { PlanStrip, useSchedule } from './schedule';
import { SendToHealthButton } from './health';

const RPE_OPTIONS = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const SET_TYPES: SetType[] = ['normal', 'warmup', 'drop', 'failure'];
const TYPE_LABEL: Record<SetType, string> = { normal: '', warmup: 'W', drop: 'D', failure: 'F' };
const PR_LABEL: Record<PRKind, string> = { weight: 'Weight PR', '1rm': '1RM PR', volume: 'Volume PR', reps: 'Rep PR' };

function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: any = null;
    let cancelled = false;
    const get = async () => {
      try {
        lock = await (navigator as any).wakeLock.request('screen');
      } catch {
        /* denied or unsupported */
      }
    };
    void get();
    const vis = () => document.visibilityState === 'visible' && !cancelled && get();
    document.addEventListener('visibilitychange', vis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', vis);
      lock?.release?.().catch(() => {});
    };
  }, [on]);
}

export function WorkoutScreen() {
  const [w, setW] = useState<Workout | null | undefined>(undefined);
  const [summary, setSummary] = useState<Workout | null>(null);
  useEffect(() => {
    void activeWorkout().then((x) => setW(x ?? null));
  }, []);
  // Each change of view (start, workout, summary) begins at the top of the page.
  const view = summary ? 'summary' : w ? `w-${w.id}` : String(w);
  useEffect(() => {
    scrollTo(0, 0);
  }, [view]);
  if (w === undefined)
    return (
      <section className="app-loading">
        <header className="screen-head">
          <h1>Workout</h1>
        </header>
      </section>
    );
  if (summary) return <Summary w={summary} onDone={() => setSummary(null)} />;
  if (!w) return <StartScreen onStart={setW} />;
  return (
    <ActiveWorkout
      initial={w}
      onEnd={(finished) => {
        setW(null);
        if (finished) setSummary(finished);
      }}
    />
  );
}

function StartScreen({ onStart }: { onStart: (w: Workout) => void }) {
  const templates = useLiveQuery(() => db.templates.orderBy('name').toArray(), []) ?? [];
  const last = useLiveQuery(() => db.workouts.orderBy('startedAt').reverse().filter((w) => w.endedAt != null).first(), []);
  const lastByTemplate = useLiveQuery(async () => {
    const m = new Map<string, string>();
    const ws = await db.workouts.orderBy('startedAt').reverse().toArray();
    for (const w of ws) if (w.templateId && w.endedAt && !m.has(w.templateId)) m.set(w.templateId, w.startedAt);
    return m;
  }, []);
  const finished = useLiveQuery(() => db.workouts.filter((w) => w.endedAt != null).toArray(), []) ?? [];
  const start = async (t?: Template) => onStart(await startWorkout(t));
  const active = templates.filter((t) => !t.archived).sort((a, b) => (a.program ?? '~').localeCompare(b.program ?? '~') || (a.programOrder ?? 0) - (b.programOrder ?? 0) || a.name.localeCompare(b.name));
  const programs = [...new Set(active.map((t) => t.program).filter(Boolean))] as string[];
  const schedule = useSchedule();
  const scheduled = schedule.mode !== 'off' ? schedule.program ?? programs[0] ?? null : null;
  const nextUp = programs.filter((p) => p !== scheduled).map((p) => ({ p, t: nextInProgram(active, finished, p) })).filter((x) => x.t);
  return (
    <section>
      <header className="screen-head">
        <h1>Workout</h1>
      </header>
      <PlanStrip onStart={start} />
      <GymSelect />
      <button className={`btn block big ${scheduled ? '' : 'primary'}`} onClick={() => start()}>
        Start empty workout
      </button>
      {last && (
        <p className="muted small">
          Last workout: {last.name}, {fmtDate(last.startedAt)}
        </p>
      )}
      {nextUp.map(({ p, t }) => (
        <button key={p} className="btn block big next-up" onClick={() => start(t)}>
          <span className="muted small">Next in {p}</span>
          <span>{t!.name}</span>
        </button>
      ))}
      <h3>Start from a template</h3>
      {active.length === 0 && <p className="muted">No templates yet. Make one on the Templates tab, or save any finished workout as a template.</p>}
      <ul className="list">
        {active.map((t) => (
          <li key={t.id}>
            <button className="row" onClick={() => start(t)}>
              <div className="grow">
                <div>{t.name}</div>
                <div className="muted small">
                  {t.items.length} exercises
                  {lastByTemplate?.get(t.id) ? ` · last done ${fmtDate(lastByTemplate.get(t.id)!)}` : ''}
                </div>
              </div>
              <span className="muted">Start</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ActiveWorkout({ initial, onEnd }: { initial: Workout; onEnd: (finished: Workout | null) => void }) {
  const settings = useSettings();
  const { byId } = useExercises();
  const [w, setW] = useState(initial);
  const [picker, setPicker] = useState<null | { replace?: string }>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const now = useNow(15000);
  useWakeLock(settings.keepAwake);

  const history = useLiveQuery(() => db.workouts.filter((x) => x.endedAt != null).toArray(), []) ?? [];
  const prs = useMemo(() => prsInWorkout(w, history), [w, history]);

  // Every change is written straight to the device, so nothing is lost if Safari reloads.
  const saving = useRef(Promise.resolve());
  const update = (fn: (draft: Workout) => void) => {
    setW((prev) => {
      const draft = structuredClone(prev);
      fn(draft);
      saving.current = saving.current.then(() => saveWorkout(draft).then(() => undefined));
      return draft;
    });
  };

  const addExercises = async (ids: string[]) => {
    const entries = await Promise.all(ids.map((id) => makeEntry(id)));
    if (picker?.replace) {
      const replaceId = picker.replace;
      update((d) => {
        const i = d.entries.findIndex((e) => e.id === replaceId);
        if (i >= 0) d.entries.splice(i, 1, { ...entries[0], supersetId: d.entries[i].supersetId, restSec: d.entries[i].restSec });
      });
    } else update((d) => d.entries.push(...entries));
    setPicker(null);
  };

  const completeSet = (entry: WorkoutEntry, set: LoggedSet) => {
    unlockAudio();
    const willBeDone = !set.done;
    update((d) => {
      const s = d.entries.find((e) => e.id === entry.id)!.sets.find((x) => x.id === set.id)!;
      s.done = willBeDone;
      s.completedAt = willBeDone ? nowIso() : null;
      // Carry this set's numbers into the next set if it is still blank.
      const sets = d.entries.find((e) => e.id === entry.id)!.sets;
      const next = sets[sets.findIndex((x) => x.id === set.id) + 1];
      if (willBeDone && next && !next.done && next.weightKg == null && next.reps == null && next.type === s.type) {
        next.weightKg = s.weightKg;
        next.reps = s.reps;
      }
    });
    if (willBeDone) {
      const rest = restAfterSet(w, entry.id);
      if (rest > 0) startRest(rest, exerciseName(byId, entry.exerciseId));
    }
  };

  const groups = w.entries.map((e, i) => ({
    inGroup: !!e.supersetId,
    first: !!e.supersetId && w.entries[i - 1]?.supersetId !== e.supersetId,
    last: !!e.supersetId && w.entries[i + 1]?.supersetId !== e.supersetId,
    linkedNext: !!e.supersetId && w.entries[i + 1]?.supersetId === e.supersetId
  }));

  const menuEntry = w.entries.find((e) => e.id === menu);
  const menuIndex = w.entries.findIndex((e) => e.id === menu);

  return (
    <section>
      <header className="screen-head">
        {editingName ? (
          <input
            className="title-input"
            autoFocus
            defaultValue={w.name}
            onBlur={(e) => {
              const v = e.target.value.trim() || w.name;
              update((d) => void (d.name = v));
              setEditingName(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        ) : (
          <h1 onClick={() => setEditingName(true)}>{w.name}</h1>
        )}
        <button className="btn small primary" onClick={() => setEnding(true)}>
          Finish
        </button>
      </header>
      <p className="muted small">
        Started {new Date(w.startedAt).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })} · {formatDuration(now - new Date(w.startedAt).getTime())} ·{' '}
        {plural(workoutSetCount(w), 'set')} done
      </p>

      {w.entries.map((entry, i) => (
        <EntryCard
          key={entry.id}
          entry={entry}
          workoutId={w.id}
          group={groups[i]}
          prs={prs}
          onOpen={() => setDetail(entry.exerciseId)}
          onMenu={() => setMenu(entry.id)}
          onComplete={(s) => completeSet(entry, s)}
          onChange={(fn) =>
            update((d) => {
              fn(d.entries.find((e) => e.id === entry.id)!);
            })
          }
        />
      ))}

      <button className="btn block" onClick={() => setPicker({})}>
        <Icon name="plus" size={18} /> Add exercises
      </button>
      <label className="notes">
        Workout notes
        <textarea rows={2} defaultValue={w.notes} onBlur={(e) => update((d) => void (d.notes = e.target.value))} />
      </label>

      {picker && <ExercisePicker single={!!picker.replace} title={picker.replace ? 'Replace exercise' : 'Add exercises'} onPick={addExercises} onClose={() => setPicker(null)} />}
      {detail && <ExerciseDetail id={detail} onClose={() => setDetail(null)} />}

      {menuEntry && (
        <Sheet title={exerciseName(byId, menuEntry.exerciseId)} onClose={() => setMenu(null)}>
          <label>
            Rest after each set
            <select
              value={menuEntry.restSec}
              onChange={(e) => update((d) => void (d.entries[menuIndex].restSec = Number(e.target.value)))}
            >
              {[0, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map((s) => (
                <option key={s} value={s}>{s === 0 ? 'No timer' : formatClock(s)}</option>
              ))}
            </select>
          </label>
          <label>
            Notes for this exercise
            <textarea rows={2} defaultValue={menuEntry.notes} onBlur={(e) => update((d) => void (d.entries[menuIndex].notes = e.target.value))} />
          </label>
          <div className="menu-buttons">
            {menuIndex < w.entries.length - 1 && (
              <button className="btn block" onClick={() => update((d) => toggleSupersetWithNext(d, menuIndex))}>
                {groups[menuIndex].linkedNext ? 'Unlink from the next exercise' : 'Superset with the next exercise'}
              </button>
            )}
            <button className="btn block" disabled={menuIndex === 0} onClick={() => update((d) => d.entries.splice(menuIndex - 1, 0, d.entries.splice(menuIndex, 1)[0]))}>
              Move up
            </button>
            <button
              className="btn block"
              disabled={menuIndex === w.entries.length - 1}
              onClick={() => update((d) => d.entries.splice(menuIndex + 1, 0, d.entries.splice(menuIndex, 1)[0]))}
            >
              Move down
            </button>
            <button className="btn block" onClick={() => { setPicker({ replace: menuEntry.id }); setMenu(null); }}>
              Replace exercise
            </button>
            <button
              className="btn block danger-text"
              onClick={() => {
                update((d) => void d.entries.splice(menuIndex, 1));
                setMenu(null);
              }}
            >
              Remove exercise
            </button>
          </div>
          <p className="muted small">In a superset the rest timer only starts after the last exercise of the group.</p>
        </Sheet>
      )}

      {ending && (
        <FinishSheet
          w={w}
          onClose={() => setEnding(false)}
          onFinish={async (drop) => {
            await saving.current;
            const done = await finishWorkout(w, drop);
            stopRest();
            onEnd(done);
          }}
          onDiscard={async () => {
            await saving.current;
            await discardWorkout(w.id);
            stopRest();
            onEnd(null);
          }}
        />
      )}
    </section>
  );
}

function EntryCard({
  entry,
  workoutId,
  group,
  prs,
  onOpen,
  onMenu,
  onComplete,
  onChange
}: {
  entry: WorkoutEntry;
  workoutId: string;
  group: { inGroup: boolean; first: boolean; last: boolean; linkedNext: boolean };
  prs: Map<string, PRKind[]>;
  onOpen: () => void;
  onMenu: () => void;
  onComplete: (s: LoggedSet) => void;
  onChange: (fn: (e: WorkoutEntry) => void) => void;
}) {
  const { byId } = useExercises();
  const { unit } = useSettings();
  const last = useLiveQuery(() => lastEntryFor(entry.exerciseId, workoutId), [entry.exerciseId, workoutId]);
  const lastSets = last?.entry.sets.filter((s) => s.done) ?? [];
  const cls = ['card', 'entry', group.inGroup ? 'superset' : '', group.first ? 'ss-first' : '', group.last ? 'ss-last' : ''].join(' ');
  let workingIndex = 0;

  return (
    <div className={cls}>
      {group.first && <div className="ss-label">Superset</div>}
      <div className="entry-head">
        <button className="link grow left" onClick={onOpen}>
          {exerciseName(byId, entry.exerciseId)}
        </button>
        {group.linkedNext ? (
          <span className="muted small rest-chip">No rest, next exercise</span>
        ) : entry.restSec > 0 && (
          <span className="muted small rest-chip">
            <Icon name="timer" size={14} /> {formatClock(entry.restSec)}
          </span>
        )}
        <button className="icon-btn" aria-label="Exercise options" onClick={onMenu}>
          <Icon name="more" />
        </button>
      </div>
      {entry.target && <p className="target small">{entry.target}</p>}
      {entry.notes && <p className="muted small">{entry.notes}</p>}
      <div className="set-grid head">
        <span>Set</span>
        <span>Last</span>
        <span>{unit}</span>
        <span>Reps</span>
        <span>RPE</span>
        <span />
      </div>
      {entry.sets.map((s, i) => {
        const label = s.type === 'normal' ? String(++workingIndex) : TYPE_LABEL[s.type];
        const prev = lastSets[i];
        const pr = prs.get(s.id);
        return (
          <div key={s.id}>
            <div className={`set-grid ${s.done ? 'done' : ''}`}>
              <button
                className={`set-type t-${s.type}`}
                aria-label={`Set ${i + 1} type ${s.type}, tap to change`}
                onClick={() => onChange((e) => void (e.sets[i].type = SET_TYPES[(SET_TYPES.indexOf(s.type) + 1) % SET_TYPES.length]))}
              >
                {label}
              </button>
              <button
                className="prev"
                disabled={!prev}
                onClick={() =>
                  prev &&
                  onChange((e) => {
                    e.sets[i].weightKg = prev.weightKg;
                    e.sets[i].reps = prev.reps;
                  })
                }
              >
                {prev ? `${prev.weightKg != null ? formatWeight(prev.weightKg, unit) : 'BW'} x ${prev.reps ?? 0}` : '-'}
              </button>
              <NumberBox
                label={`Set ${i + 1} weight`}
                value={toDisplay(s.weightKg, unit) != null ? Number(formatWeight(s.weightKg, unit)) : null}
                onChange={(v) => onChange((e) => void (e.sets[i].weightKg = fromDisplay(v, unit)))}
              />
              <NumberBox label={`Set ${i + 1} reps`} value={s.reps} onChange={(v) => onChange((e) => void (e.sets[i].reps = v == null ? null : Math.round(v)))} />
              <select
                className="rpe"
                aria-label={`Set ${i + 1} RPE`}
                value={s.rpe ?? ''}
                onChange={(ev) => onChange((e) => void (e.sets[i].rpe = ev.target.value ? Number(ev.target.value) : null))}
              >
                <option value="">-</option>
                {RPE_OPTIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
              <button className={`check ${s.done ? 'on' : ''}`} aria-label={s.done ? 'Mark set not done' : 'Mark set done'} onClick={() => onComplete(s)}>
                <Icon name="check" size={22} />
              </button>
            </div>
            {pr && s.done && (
              <div className="pr-line">
                <Icon name="trophy" size={14} /> {pr.map((p) => PR_LABEL[p]).join(', ')}
              </div>
            )}
          </div>
        );
      })}
      <div className="entry-foot">
        <button className="link" onClick={() => onChange((e) => void e.sets.push(blankSet(e.sets[e.sets.length - 1])))}>
          <Icon name="plus" size={16} /> Add set
        </button>
        {entry.sets.length > 0 && (
          <button className="link muted" onClick={() => onChange((e) => void e.sets.pop())}>
            Remove last set
          </button>
        )}
      </div>
    </div>
  );
}

function FinishSheet({ w, onClose, onFinish, onDiscard }: { w: Workout; onClose: () => void; onFinish: (drop: boolean) => void; onDiscard: () => void }) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const open = w.entries.reduce((n, e) => n + e.sets.filter((s) => !s.done).length, 0);
  const done = workoutSetCount(w);
  return (
    <Sheet title="Finish workout" onClose={onClose}>
      <p>
        {plural(done, 'set')} done.{open > 0 ? ` ${plural(open, 'set')} not ticked off will be left out.` : ''}
      </p>
      <button className="btn primary block big" disabled={done === 0} onClick={() => onFinish(true)}>
        Finish and save
      </button>
      {done === 0 && <p className="muted small">Tick off at least one set to save this workout.</p>}
      <button className="btn block" onClick={onClose}>
        Keep going
      </button>
      {confirmDiscard ? (
        <button className="btn block danger" onClick={onDiscard}>
          Yes, delete this workout
        </button>
      ) : (
        <button className="btn block danger-text" onClick={() => setConfirmDiscard(true)}>
          Discard workout
        </button>
      )}
    </Sheet>
  );
}

function Summary({ w, onDone }: { w: Workout; onDone: () => void }) {
  const { unit } = useSettings();
  const { byId } = useExercises();
  const history = useLiveQuery(() => db.workouts.filter((x) => x.endedAt != null).toArray(), []) ?? [];
  const prs = prsInWorkout(w, history);
  const [saved, setSaved] = useState(false);
  const [name, setName] = useState(w.name);
  const prList = w.entries.flatMap((e) =>
    e.sets.filter((s) => prs.has(s.id)).map((s) => ({ ex: exerciseName(byId, e.exerciseId), s, kinds: prs.get(s.id)! }))
  );
  return (
    <section>
      <header className="screen-head">
        <h1>Workout saved</h1>
      </header>
      <div className="stats">
        <div><span className="muted small">Time</span><strong>{formatDuration(new Date(w.endedAt!).getTime() - new Date(w.startedAt).getTime())}</strong></div>
        <div><span className="muted small">Sets</span><strong>{workoutSetCount(w)}</strong></div>
        <div><span className="muted small">Volume</span><strong>{formatWeight(workoutVolumeKg(w), unit)} {unit}</strong></div>
      </div>
      {prList.length > 0 && (
        <>
          <h3>Personal records</h3>
          <ul className="plain">
            {prList.map(({ ex, s, kinds }) => (
              <li key={s.id}>
                {ex}: {formatWeight(s.weightKg, unit)} {unit} x {s.reps} ({kinds.map((k) => PR_LABEL[k]).join(', ')})
              </li>
            ))}
          </ul>
        </>
      )}
      {!w.templateId && !saved && (
        <div className="card">
          <label>
            Save as a template
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button
            className="btn block"
            onClick={async () => {
              await templateFromWorkout(w, name.trim() || w.name);
              setSaved(true);
            }}
          >
            Save template
          </button>
        </div>
      )}
      {saved && <p className="muted">Template saved.</p>}
      <SendToHealthButton w={w} />
      <BackupNudge />
      <button className="btn primary block big" onClick={onDone}>
        Done
      </button>
    </section>
  );
}

function BackupNudge() {
  const s = useLiveQuery(() => getSettings(), []);
  if (!s) return null;
  const days = s.lastBackupAt ? (Date.now() - new Date(s.lastBackupAt).getTime()) / 86400000 : Infinity;
  if (days < 7) return null;
  return <p className="warn small">{s.lastBackupAt ? `Last backup file was ${Math.floor(days)} days ago.` : 'You have not saved a backup file yet.'} Go to Settings to save one to iCloud Drive.</p>;
}
