import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, saveSettings } from '../lib/db';
import { guessLoadCount, isDumbbell } from '../lib/load';
import { newId, nowIso } from '../lib/ids';
import { imageUrl, normaliseName } from '../lib/library';
import { epley1RM, formatWeight, isWorkingSet, recordsFor, rirLabel } from '../lib/calc';
import { fmtSec, isTimedSet, setText } from '../lib/timed';
import { isWeightMetric, METRIC_LABEL, metricsFor, sessionValue, workingSetsOf } from '../lib/trend';
import type { Exercise, Workout } from '../lib/types';
import { fmtDate, Icon, Sheet, titleCase, useExercises, useLoadFactor, useSettings } from './common';
import { roleOf } from '../lib/workouts';
import { EQUIPMENT, MUSCLES, searchExercises } from './exercisePicker';

export function CustomExerciseForm({ initial, initialName = '', onSaved }: { initial?: Exercise; initialName?: string; onSaved: (e: Exercise) => void }) {
  const { all } = useExercises();
  const [name, setName] = useState(initial?.name ?? initialName);
  const [equipment, setEquipment] = useState(initial?.equipment ?? 'barbell');
  const [primary, setPrimary] = useState(initial?.primaryMuscles[0] ?? 'chest');
  const [secondary, setSecondary] = useState<string[]>(initial?.secondaryMuscles ?? []);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const dupe = useMemo(() => {
    const n = normaliseName(name);
    return n ? all.find((e) => e.id !== initial?.id && normaliseName(e.name) === n) : undefined;
  }, [name, all, initial]);

  const save = async () => {
    // Start from the stored record: the one on screen may be showing photos and steps borrowed
    // from the library, and the link to that library exercise has to survive an edit.
    const stored = initial ? await db.customExercises.get(initial.id) : undefined;
    const primaryMuscles = stored?.primaryMuscles[0] === primary ? stored.primaryMuscles : [primary];
    const ex: Exercise = {
      category: 'strength',
      instructions: [],
      images: [],
      createdAt: nowIso(),
      ...stored,
      id: initial?.id ?? newId(),
      name: name.trim(),
      equipment,
      primaryMuscles,
      secondaryMuscles: secondary.filter((m) => !primaryMuscles.includes(m)),
      source: 'custom',
      notes,
      updatedAt: nowIso()
    };
    await db.customExercises.put(ex);
    onSaved(ex);
  };

  return (
    <div className="form">
      <label>
        Name
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Landmine press" />
      </label>
      {dupe && <p className="warn small">There is already an exercise called "{dupe.name}". You can still save this one.</p>}
      <label>
        Equipment
        <select value={equipment} onChange={(e) => setEquipment(e.target.value)}>
          {EQUIPMENT.map((m) => (
            <option key={m} value={m}>{titleCase(m)}</option>
          ))}
        </select>
      </label>
      <label>
        Main muscle
        <select value={primary} onChange={(e) => setPrimary(e.target.value)}>
          {MUSCLES.map((m) => (
            <option key={m} value={m}>{titleCase(m)}</option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Also works</legend>
        <div className="chips wrap">
          {MUSCLES.filter((m) => m !== primary).map((m) => (
            <button
              type="button"
              key={m}
              className={`chip ${secondary.includes(m) ? 'on' : ''}`}
              onClick={() => setSecondary((s) => (s.includes(m) ? s.filter((x) => x !== m) : [...s, m]))}
            >
              {titleCase(m)}
            </button>
          ))}
        </div>
      </fieldset>
      <label>
        Notes
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Seat height, grip, cues" />
      </label>
      <button className="btn primary block" disabled={!name.trim()} onClick={save}>
        Save exercise
      </button>
    </div>
  );
}

function Pictures({ images, name }: { images: string[]; name: string }) {
  const [i, setI] = useState(0);
  // No signal and not on the phone yet: no broken picture.
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (images.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % images.length), 1200);
    return () => clearInterval(t);
  }, [images.length]);
  if (!images.length || failed) return null;
  return <img className="ex-img" onError={() => setFailed(true)} src={imageUrl(images[i])} alt={`${name}, position ${i + 1}`} loading="lazy" crossOrigin="anonymous" />;
}

export interface ChartOverlay {
  points: { t: number; v: number }[];
  unit: string;
  label: string;
}

/**
 * Line chart of one value per session. An overlay (bodyweight, 2.35) is drawn as a
 * dashed line on its own scale over the same dates, so both trends fill the height.
 */
export function TrendChart({ points, unit, label = 'Best estimated 1RM per session', overlay }: { points: { t: number; v: number }[]; unit: string; label?: string; overlay?: ChartOverlay | null }) {
  const [at, setAt] = useState<number | null>(null);
  const gid = useId().replace(/:/g, '');
  if (points.length < 2) return null;
  const W = 320, H = 132, P = 8;
  const xs = points.map((p) => p.t), ys = points.map((p) => p.v);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const sx = (t: number) => P + ((t - x0) / (x1 - x0 || 1)) * (W - 2 * P);
  const sy = (v: number) => H - P - ((v - y0) / (y1 - y0 || 1)) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.t).toFixed(1)},${sy(p.v).toFixed(1)}`).join(' ');
  // Slide a finger along the chart to read one session.
  const near = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(sx(p.t) - x) < Math.abs(sx(points[best].t) - x)) best = i; });
    setAt(best);
  };
  const shown = at != null && points[at] ? points[at] : null;
  const top = points.reduce((b, p) => (p.v > b.v ? p : b), points[0]);
  const end = points[points.length - 1];
  const day = (t: number) => fmtDate(new Date(t).toISOString(), x1 - x0 > 300 * 86_400_000 ? { month: 'short', year: 'numeric' } : { month: 'short', day: 'numeric' });
  const ov = overlay ? overlayInRange(overlay.points, x0, x1) : [];
  let od = '', oy0 = 0, oy1 = 0, osy = (v: number) => v;
  if (ov.length >= 2) {
    oy0 = Math.min(...ov.map((p) => p.v));
    oy1 = Math.max(...ov.map((p) => p.v));
    // Pad a flat or nearly flat bodyweight so small swings don't fill the whole height.
    const pad = Math.max(0, (oy1 - oy0 < 4 ? 4 - (oy1 - oy0) : 0) / 2);
    const lo = oy0 - pad, hi = oy1 + pad;
    osy = (v: number) => H - P - ((v - lo) / (hi - lo || 1)) * (H - 2 * P);
    od = ov.map((p, i) => `${i ? 'L' : 'M'}${sx(p.t).toFixed(1)},${osy(p.v).toFixed(1)}`).join(' ');
  }
  return (
    <figure className="chart">
      <svg className="chart-touch" onPointerDown={near} onPointerMove={(e) => (e.buttons || e.pointerType === 'mouse') && near(e)} onPointerLeave={() => setAt(null)} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}, ${points.length} sessions${od ? `, with ${overlay!.label.toLowerCase()}` : ''}`}>
        {od && <path className="chart-overlay" d={od} fill="none" />}
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--accent)" stopOpacity={0.42} />
            <stop offset="1" stopColor="var(--accent)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <path d={`${d} L${sx(end.t).toFixed(1)},${H} L${sx(points[0].t).toFixed(1)},${H} Z`} fill={`url(#${gid})`} />
        <path key={d} className="chart-path" pathLength={1} d={d} fill="none" stroke="var(--accent)" strokeWidth={2.6} strokeLinejoin="round" strokeLinecap="round" />
        {points.length <= 24 && points.map((p) => <circle key={p.t} cx={sx(p.t)} cy={sy(p.v)} r={2.4} fill="var(--accent)" />)}
        <circle cx={sx(top.t)} cy={sy(top.v)} r={4} className="chart-top" />
        {shown && (
          <>
            <line x1={sx(shown.t)} x2={sx(shown.t)} y1={0} y2={H} className="chart-line" />
            <circle cx={sx(shown.t)} cy={sy(shown.v)} r={4.5} className="chart-dot" />
          </>
        )}
      </svg>
      <div className="chart-axis small muted" aria-hidden="true">
        <span>{day(x0)}</span>
        {shown ? <strong>{fmtDate(new Date(shown.t).toISOString(), { month: 'short', day: 'numeric', year: 'numeric' })}: {fmtOv(shown.v)} {unit}</strong> : <span className="chart-best"><i /> Best {fmtOv(top.v)}, {day(top.t)}</span>}
        <span>{day(x1)}</span>
      </div>
      <figcaption className="muted small">
        {od ? <span className="chart-key accent" aria-hidden="true" /> : null}
        {label}, {Math.round(y0)} to {Math.round(y1)} {unit}
        {od && (
          <>
            <br />
            <span className="chart-key dashed" aria-hidden="true" />
            {overlay!.label}, {fmtOv(oy0)} to {fmtOv(oy1)} {overlay!.unit}
          </>
        )}
      </figcaption>
    </figure>
  );
}

const fmtOv = (v: number) => String(Math.round(v * 10) / 10);

/**
 * The overlay points between x0 and x1. The weigh in before the first session is
 * carried to the left edge and the last one to the right edge, so the line spans the chart.
 */
export function overlayInRange(pts: { t: number; v: number }[], x0: number, x1: number): { t: number; v: number; real: boolean }[] {
  const inside = pts.filter((p) => p.t >= x0 && p.t <= x1).map((p) => ({ ...p, real: true }));
  const before = [...pts].reverse().find((p) => p.t < x0);
  if (before) inside.unshift({ t: x0, v: before.v, real: false });
  const last = inside[inside.length - 1];
  if (last && last.t < x1) inside.push({ t: x1, v: last.v, real: false });
  return inside;
}

/**
 * With `liveTemplateId` (opened from a running workout) the sheet leads with history:
 * best sets with their dates, then past sessions, starting with this program day so the
 * numbers match what you are doing now. Photos and steps follow below.
 */
export function ExerciseDetail({ id, onClose, liveTemplateId, liveWorkoutId }: { id: string; onClose: () => void; liveTemplateId?: string | null; liveWorkoutId?: string }) {
  const { byId } = useExercises();
  const { unit } = useSettings();
  const factor = useLoadFactor();
  const ex = byId.get(id);
  const [editing, setEditing] = useState(false);
  const workouts = useLiveQuery(async () => (await db.workouts.orderBy('startedAt').toArray()).reverse(), []) ?? [];
  const finished = workouts.filter((w) => w.endedAt && w.id !== liveWorkoutId);
  const live = liveTemplateId !== undefined;
  const tName = useLiveQuery(async () => (liveTemplateId ? (await db.templates.get(liveTemplateId))?.name ?? '' : ''), [liveTemplateId]) ?? '';
  const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');
  // Same program day: started from this template, or imported under the same name.
  const isDay = (w: Workout) => !!liveTemplateId && (w.templateId === liveTemplateId || (w.templateId == null && !!tName && norm(w.name) === norm(tName)));
  const sameDayCount = liveTemplateId ? finished.filter((w) => isDay(w) && w.entries.some((e) => e.exerciseId === id && e.sets.some(isWorkingSet))).length : 0;
  const [pick, setScope] = useState<'day' | 'all' | null>(null);
  const scope = pick ?? (sameDayCount ? 'day' : 'all');
  const allSessions = finished
    .map((w) => ({ w, entries: w.entries.filter((e) => e.exerciseId === id) }))
    .filter((x) => x.entries.some((e) => e.sets.some(isWorkingSet)));
  const sessions = live && scope === 'day' ? allSessions.filter(({ w }) => isDay(w)) : allSessions;
  const rec = recordsFor(id, finished);
  // Charted by estimated 1RM, or by reps or seconds when that is what the exercise is done in.
  const metric = metricsFor(allSessions.flatMap(({ w }) => workingSetsOf(w, id))).best;
  const trend = allSessions
    .map(({ w }) => {
      const v = sessionValue(workingSetsOf(w, id), metric);
      return { t: new Date(w.startedAt).getTime(), v: isWeightMetric(metric) ? Number(formatWeight(v, unit)) : v };
    })
    .filter((p) => p.v > 0)
    .reverse();

  if (!ex) return null;
  if (editing)
    return (
      <Sheet title="Edit exercise" onClose={() => setEditing(false)}>
        <CustomExerciseForm initial={ex} onSaved={() => setEditing(false)} />
      </Sheet>
    );

  return (
    <Sheet
      title={ex.name}
      onClose={onClose}
      actions={ex.source === 'custom' && <button className="btn small" onClick={() => setEditing(true)}>Edit</button>}
    >
      {live ? (
        <>
      {live && <LiveBests id={id} workouts={finished} />}
      {sessions.length > 0 && <h3>History</h3>}
      {live && sameDayCount > 0 && (
        <div className="seg">
          <button className={scope === 'day' ? 'on' : ''} onClick={() => setScope('day')}>This workout ({sameDayCount})</button>
          <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Everywhere ({allSessions.length})</button>
        </div>
      )}
      <HistoryList key={`${id}-${scope}`} sessions={sessions} unit={unit} />
      <Pictures images={ex.images} name={ex.name} />
      <p className="muted">
        {titleCase(ex.primaryMuscles.join(', '))}
        {ex.secondaryMuscles.length ? `, also ${ex.secondaryMuscles.join(', ')}` : ''} · {titleCase(ex.equipment)}
      </p>
      <LoadCountRow ex={ex} />
      {ex.notes && <p>{ex.notes}</p>}
      <h3>Records</h3>
      <Records id={id} rec={rec} />
      <TrendChart points={trend} unit={isWeightMetric(metric) ? unit : metric === 'time' ? 'seconds' : 'reps'} label={METRIC_LABEL[metric]} />
        </>
      ) : (
        <>
      <Pictures images={ex.images} name={ex.name} />
      <p className="muted">
        {titleCase(ex.primaryMuscles.join(', '))}
        {ex.secondaryMuscles.length ? `, also ${ex.secondaryMuscles.join(', ')}` : ''} · {titleCase(ex.equipment)}
      </p>
      <LoadCountRow ex={ex} />
      {ex.notes && <p>{ex.notes}</p>}
      <h3>Records</h3>
      <Records id={id} rec={rec} />
      <TrendChart points={trend} unit={isWeightMetric(metric) ? unit : metric === 'time' ? 'seconds' : 'reps'} label={METRIC_LABEL[metric]} />
      {sessions.length > 0 && <h3>History</h3>}
      {live && sameDayCount > 0 && (
        <div className="seg">
          <button className={scope === 'day' ? 'on' : ''} onClick={() => setScope('day')}>This workout ({sameDayCount})</button>
          <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Everywhere ({allSessions.length})</button>
        </div>
      )}
      <HistoryList key={`${id}-${scope}`} sessions={sessions} unit={unit} />
        </>
      )}
      {ex.baseId && byId.get(ex.baseId) && (
        <p className="muted small">Photos and steps are from {byId.get(ex.baseId)!.name}, the closest exercise in the library. Your sets here are kept separate.</p>
      )}
      {ex.instructions.length > 0 && (
        <>
          <h3>How to</h3>
          <ol className="instructions">
            {ex.instructions.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </>
      )}
      {ex.source === 'custom' && (
        <button
          className="btn block danger-text"
          onClick={async () => {
            await db.customExercises.put({ ...ex, archived: !ex.archived, updatedAt: nowIso() });
            onClose();
          }}
        >
          {ex.archived ? 'Restore exercise' : 'Hide exercise (history is kept)'}
        </button>
      )}
      {ex.source === 'library' && <p className="muted small">Exercise description and photos: Free Exercise DB, public domain.</p>}
    </Sheet>
  );
}

export function ExercisesScreen({ title = 'Exercises', seg }: { title?: string; seg?: ReactNode } = {}) {
  const { all } = useExercises();
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('');
  const [equipment, setEquipment] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [onlyCustom, setOnlyCustom] = useState(false);
  const results = useMemo(
    () => searchExercises(all, q, muscle, equipment).filter((e) => !onlyCustom || e.source === 'custom').sort((a, b) => (q.trim() ? 0 : a.name.localeCompare(b.name))),
    [all, q, muscle, equipment, onlyCustom]
  );
  return (
    <section>
      <header className="screen-head">
        <h1>{title}</h1>
        <button className="btn small" onClick={() => setCreating(true)}>
          <Icon name="plus" size={16} /> New
        </button>
      </header>
      {seg}
      <div className="search">
        <Icon name="search" size={18} />
        <input type="search" placeholder={`Search ${all.filter((e) => !e.archived).length} exercises`} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="filters">
        <select value={muscle} onChange={(e) => setMuscle(e.target.value)} aria-label="Muscle">
          <option value="">All muscles</option>
          {MUSCLES.map((m) => (
            <option key={m} value={m}>{titleCase(m)}</option>
          ))}
        </select>
        <select value={equipment} onChange={(e) => setEquipment(e.target.value)} aria-label="Equipment">
          <option value="">All equipment</option>
          {EQUIPMENT.map((m) => (
            <option key={m} value={m}>{titleCase(m)}</option>
          ))}
        </select>
        <button className={`chip ${onlyCustom ? 'on' : ''}`} onClick={() => setOnlyCustom(!onlyCustom)}>Mine</button>
      </div>
      <ul className="list">
        {results.slice(0, 200).map((e) => (
          <li key={e.id}>
            <button className="row" onClick={() => setOpen(e.id)}>
              <Thumb e={e} />
              <div className="grow">
                <div className="clamp">{e.name}</div>
                <div className="muted small">
                  {titleCase(e.primaryMuscles.join(', ') || 'other')} · {titleCase(e.equipment)}
                  {e.source === 'custom' ? ' · Custom' : ''}
                </div>
              </div>
            </button>
          </li>
        ))}
      </ul>
      {results.length > 200 && <p className="muted small center">Showing 200 of {results.length}. Search to narrow it down.</p>}
      {open && <ExerciseDetail id={open} onClose={() => setOpen(null)} />}
      {creating && (
        <Sheet title="New exercise" onClose={() => setCreating(false)}>
          <CustomExerciseForm initialName={q} onSaved={() => setCreating(false)} />
        </Sheet>
      )}
    </section>
  );
}

export function Thumb({ e }: { e: Exercise }) {
  const [failed, setFailed] = useState(false);
  if (!e.images[0] || failed) return <span className="thumb blank">{e.name.slice(0, 1)}</span>;
  return <img className="thumb" src={imageUrl(e.images[0])} alt="" loading="lazy" decoding="async" crossOrigin="anonymous" onError={() => setFailed(true)} />;
}

/** Past sessions for one exercise. Shows the newest 3; the rest sit behind a Show all button. */
const HISTORY_PREVIEW = 3;
function HistoryList({ sessions, unit }: { sessions: { w: Workout; entries: Workout['entries'] }[]; unit: ReturnType<typeof useSettings>['unit'] }) {
  const [all, setAll] = useState(false);
  const shown = all ? sessions : sessions.slice(0, HISTORY_PREVIEW);
  const hidden = sessions.length - HISTORY_PREVIEW;
  return (
    <>
      {shown.map(({ w, entries }) => (
        <div key={w.id} className="card">
          <div className="muted small">{fmtDate(w.startedAt, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })} · {w.name}</div>
          {entries.map((e, ei) => {
            let n = 0;
            return (
              <div key={e.id}>
                {entries.length > 1 && <div className="muted small hist-part">{entries.some((x) => roleOf(x.sets) === 'warmup') ? (roleOf(e.sets) === 'warmup' ? 'Warm up' : 'Working sets') : ei === 0 ? 'First time in the workout' : `Time ${ei + 1} in the workout`}</div>}
                {e.sets.filter((s) => s.done).map((s) => (
                  <div key={s.id} className="set-line">
                    <span className="muted">{s.type === 'warmup' ? 'W' : ++n}</span>
                    <span>{setText(s, unit, { bw: 'Body weight' })}</span>
                    {s.rpe != null && <span className="muted">RIR {rirLabel(s.rpe)}</span>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ))}
      {hidden > 0 && (
        <button className="btn block hist-more" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show all ${sessions.length} sessions (${hidden} more)`}
        </button>
      )}
    </>
  );
}

/** All time records in up to 3 tiles: weights, reps for body weight lifts, or time for holds. */
function Records({ id, rec }: { id: string; rec: ReturnType<typeof recordsFor> }) {
  const { unit } = useSettings();
  const factor = useLoadFactor();
  const tiles: [string, string][] = [];
  if (rec.longestSec != null) tiles.push(['Longest', fmtSec(rec.longestSec)]);
  if (rec.heaviestTimedKg) tiles.push(['Heaviest hold', `${formatWeight(rec.heaviestTimedKg, unit)} ${unit}`]);
  if (rec.heaviestKg) {
    tiles.push(['Heaviest', `${formatWeight(rec.heaviestKg, unit)} ${unit}`]);
    tiles.push(['Est. 1RM', `${formatWeight(rec.best1RMKg, unit)} ${unit}`]);
    if (rec.bestSetVolumeKg != null && rec.bodyweightReps == null) tiles.push(['Best set', `${formatWeight(rec.bestSetVolumeKg * factor(id), unit)} ${unit}`]);
  }
  if (rec.bodyweightReps != null) tiles.push([rec.heaviestKg ? 'Reps at body weight' : 'Most reps', String(rec.bodyweightReps)]);
  if (!tiles.length) return <p className="muted">No working sets logged yet.</p>;
  return (
    <>
      <div className="stats">
        {tiles.map(([k, v]) => (
          <div key={k}><span className="muted small">{k}</span><strong>{v}</strong></div>
        ))}
      </div>
      <p className="muted small">
        {rec.heaviestKg ? 'Estimated 1RM uses the Epley formula: weight × (1 + reps / 30). ' : ''}Warmup sets are not counted.
      </p>
    </>
  );
}

/** Best sets with the date each was done, for the history view during a workout. */
function LiveBests({ id, workouts }: { id: string; workouts: Workout[] }) {
  const { unit } = useSettings();
  let heavy: { kg: number; reps: number; at: string } | null = null;
  let oneRm: { kg: number; at: string } | null = null;
  let reps: { reps: number; kg: number | null; at: string } | null = null;
  let vol: { kg: number; w: number; reps: number; at: string } | null = null;
  let long: { sec: number; kg: number; at: string } | null = null;
  let heavyHold: { sec: number; kg: number; at: string } | null = null;
  for (const w of workouts)
    for (const e of w.entries)
      if (e.exerciseId === id)
        for (const s of e.sets) {
          if (!isWorkingSet(s)) continue;
          const kg = s.weightKg ?? 0;
          if (isTimedSet(s)) {
            const x = { sec: s.sec!, kg, at: w.startedAt };
            if (!long || x.sec > long.sec || (x.sec === long.sec && kg > long.kg)) long = x;
            if (kg > 0 && (!heavyHold || kg > heavyHold.kg || (kg === heavyHold.kg && x.sec > heavyHold.sec))) heavyHold = x;
            continue;
          }
          const r = s.reps ?? 0;
          if (kg > 0 && (!heavy || kg > heavy.kg || (kg === heavy.kg && r > heavy.reps))) heavy = { kg, reps: r, at: w.startedAt };
          const e1 = epley1RM(s.weightKg, s.reps);
          if (e1 && (!oneRm || e1 > oneRm.kg)) oneRm = { kg: e1, at: w.startedAt };
          if (!reps || r > reps.reps) reps = { reps: r, kg: s.weightKg, at: w.startedAt };
          if (kg * r > 0 && (!vol || kg * r > vol.kg)) vol = { kg: kg * r, w: kg, reps: r, at: w.startedAt };
        }
  if (!heavy && !reps && !long) return <p className="muted">No sets logged for this exercise yet.</p>;
  const d = (at: string) => fmtDate(at, { month: 'short', day: 'numeric', year: 'numeric' });
  const rows: [string, string, string][] = [];
  if (long) rows.push(['Longest', setText({ weightKg: long.kg, reps: null, sec: long.sec }, unit), d(long.at)]);
  if (heavyHold && heavyHold.kg > long!.kg) rows.push(['Heaviest hold', setText({ weightKg: heavyHold.kg, reps: null, sec: heavyHold.sec }, unit), d(heavyHold.at)]);
  if (heavy) rows.push(['Heaviest', `${formatWeight(heavy.kg, unit)} ${unit} × ${heavy.reps}`, d(heavy.at)]);
  if (oneRm) rows.push(['Est. 1RM', `${formatWeight(oneRm.kg, unit)} ${unit}`, d(oneRm.at)]);
  if (reps) rows.push(['Most reps', `${reps.reps}${reps.kg ? ` at ${formatWeight(reps.kg, unit)} ${unit}` : ''}`, d(reps.at)]);
  if (vol) rows.push(['Most volume', `${formatWeight(vol.w, unit)} ${unit} × ${vol.reps} = ${Math.round(Number(formatWeight(vol.kg, unit))).toLocaleString('en-CA')} ${unit}`, d(vol.at)]);
  return (
    <>
      <h3>Best sets</h3>
      <div className="card bests">
        {rows.map(([k, v, at]) => (
          <div key={k} className="best-row">
            <span>{k}</span>
            <span className="best-v">{v}<span className="muted small">{at}</span></span>
          </div>
        ))}
      </div>
    </>
  );
}

/** Link out to a YouTube search for this lift. No video is stored in the app or picked for you. */
export function videoSearchUrl(name: string): string {
  return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`how to ${name} exercise proper form`);
}

/**
 * "How to" pop-up: the start and finish photos play back and forth like a short clip,
 * with play/pause and a tap to step through, then the muscles, the steps, and a button
 * that opens YouTube for a real video.
 */
export function ExerciseDemo({ id, onClose }: { id: string; onClose: () => void }) {
  const { byId } = useExercises();
  const ex = byId.get(id);
  const images = ex?.images ?? [];
  const [i, setI] = useState(0);
  // With Reduce Motion on, start paused on the start photo; tap Play to run it.
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (!playing || images.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % images.length), 900);
    return () => clearInterval(t);
  }, [playing, images.length]);
  if (!ex) return null;
  const base = ex.baseId ? byId.get(ex.baseId) : undefined;
  const label = (n: number) => (images.length === 2 ? (n === 0 ? 'Start' : 'Finish') : `Step ${n + 1}`);
  return (
    <Sheet tall title={ex.name} onClose={onClose}>
      {images.length > 0 ? (
        <div className="demo">
          <button className="demo-stage" aria-label={playing ? 'Pause' : 'Play'} onClick={() => setPlaying((p) => !p)}>
            {images.map((src, n) => (
              <img key={src} className={n === i ? 'on' : ''} src={imageUrl(src)} alt={`${ex.name}, ${label(n).toLowerCase()} position`} crossOrigin="anonymous" />
            ))}
            <span className="demo-badge">{label(i)}</span>
            {!playing && <span className="demo-play"><Icon name="play" size={28} /></span>}
          </button>
          {images.length > 1 && (
            <div className="seg demo-seg">
              {images.map((_, n) => (
                <button key={n} className={!playing && n === i ? 'on' : ''} onClick={() => { setPlaying(false); setI(n); }}>{label(n)}</button>
              ))}
              <button className={playing ? 'on' : ''} onClick={() => setPlaying(true)}>Play</button>
            </div>
          )}
        </div>
      ) : (
        <p className="muted">No photos for this exercise yet. The video button below finds one on YouTube.</p>
      )}
      <a className="btn block primary demo-video" href={videoSearchUrl(ex.name)} target="_blank" rel="noopener noreferrer">
        <Icon name="play" size={18} /> Watch a video on YouTube
      </a>
      <p className="muted small">Opens YouTube with a search for this exercise. Pick a video from a coach you trust.</p>
      <p className="muted">
        {titleCase(ex.primaryMuscles.join(', '))}
        {ex.secondaryMuscles.length ? `, also ${ex.secondaryMuscles.join(', ')}` : ''}
        {ex.equipment ? ` · ${titleCase(ex.equipment)}` : ''}
      </p>
      {ex.notes && <p>{ex.notes}</p>}
      {ex.instructions.length > 0 && (
        <>
          <h3>How to</h3>
          <ol className="instructions">
            {ex.instructions.map((s, n) => <li key={n}>{s}</li>)}
          </ol>
        </>
      )}
      {base && <p className="muted small">Photos and steps are from {base.name}, the closest exercise in the library.</p>}
      {(ex.source === 'library' || base) && <p className="muted small">Exercise photos and steps: Free Exercise DB, public domain.</p>}
    </Sheet>
  );
}

/** Small row that opens the How to pop-up. Used inside an expanded template exercise. */
export function DemoButton({ id, onOpen }: { id: string; onOpen: () => void }) {
  const { byId } = useExercises();
  const ex = byId.get(id);
  if (!ex) return null;
  return (
    <button className="demo-row" onClick={onOpen}>
      <span className="demo-thumb">
        <Thumb e={ex} />
        <span className="demo-thumb-play"><Icon name="play" size={14} /></span>
      </span>
      <span className="grow">
        <strong>How to do it</strong>
        <span className="muted small">Moving demo, steps and a video</span>
      </span>
      <Icon name="chevron" size={18} />
    </button>
  );
}

/**
 * Dumbbell weight is logged per dumbbell. This switch says whether the lift uses a pair,
 * so total lifted counts the weight twice, or one dumbbell. Records stay per dumbbell.
 */
function LoadCountRow({ ex }: { ex: Exercise }) {
  const settings = useSettings();
  const override = settings.loadCount?.[ex.id];
  if (!isDumbbell(ex) && override == null) return null;
  const guess = guessLoadCount(ex);
  const now = override ?? guess;
  const set = (n: 1 | 2) => {
    const next = { ...(settings.loadCount ?? {}) };
    if (n === guess) delete next[ex.id];
    else next[ex.id] = n;
    void saveSettings({ loadCount: next });
  };
  return (
    <div className="load-count">
      <span className="muted small">Total lifted counts</span>
      <div className="seg">
        <button className={now === 2 ? 'on' : ''} onClick={() => set(2)}>Both dumbbells (x2)</button>
        <button className={now === 1 ? 'on' : ''} onClick={() => set(1)}>One (x1)</button>
      </div>
      <p className="muted small">Log the weight of one dumbbell. Heaviest, 1RM and rep records stay per dumbbell.</p>
    </div>
  );
}
