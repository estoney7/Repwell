import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { formatDuration, formatTotal, formatWeight, prsInWorkout, weekStart, workoutSetCount, workoutVolumeKg, type PRKind } from '../lib/calc';
import { parseBackup, restoreBackup } from '../lib/backup';
import { nextInProgram, startWorkout } from '../lib/workouts';
import type { Template, Workout } from '../lib/types';
import { exerciseName, fmtDate, Icon, plural, useExercises, useSettings } from './common';
import { GymSelect } from './gyms';
import { usePlan, useSchedule } from './schedule';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PR_SHORT: Record<PRKind, string> = { weight: 'Heaviest', '1rm': 'Best 1RM', volume: 'Best set', reps: 'Most reps' };

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const sortTemplates = (a: Template, b: Template) =>
  (a.program ?? '~').localeCompare(b.program ?? '~') || (a.programOrder ?? 0) - (b.programOrder ?? 0) || a.name.localeCompare(b.name);

/** The Workout tab when no workout is running: what to do today, this week, and recent results. */
export function HomeScreen({ onStart }: { onStart: (w: Workout) => void }) {
  const templatesQ = useLiveQuery(() => db.templates.toArray(), []);
  const finishedQ = useLiveQuery(() => db.workouts.orderBy('startedAt').reverse().filter((w) => w.endedAt != null).toArray(), []);
  const templates = (templatesQ ?? []).filter((t) => !t.archived).sort(sortTemplates);
  const finished = finishedQ ?? [];
  const loaded = templatesQ !== undefined && finishedQ !== undefined;
  const start = async (t?: Template) => onStart(await startWorkout(t));
  const today = new Date();

  return (
    <section className="home">
      <header className="home-head">
        <div>
          <div className="eyebrow">{today.toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' })}</div>
          <h1>Workout</h1>
        </div>
        <GymSelect compact />
      </header>
      {loaded && (
        <>
          <Hero templates={templates} finished={finished} onStart={start} />
          <button className="btn block quiet" onClick={() => start()}>
            <Icon name="plus" size={18} /> Start an empty workout
          </button>
          <ThisWeek finished={finished} />
          <RecentPRs finished={finished} />
          {finished[0] && <LastWorkout w={finished[0]} />}
          <QuickTemplates templates={templates} finished={finished} onStart={start} />
        </>
      )}
    </section>
  );
}

/** "Day 3: Back" shows as "Back" next to its number badge. */
export const shortName = (t: Template) => (t.programOrder ? t.name.replace(/^day\s*\d+\s*[:.-]\s*/i, '') || t.name : t.name);

function templateMeta(t: Template) {
  const sets = t.items.reduce((n, i) => n + i.sets.length, 0);
  return `${plural(t.items.length, 'exercise')} · ${plural(sets, 'set')}`;
}

function Hero({ templates, finished, onStart }: { templates: Template[]; finished: Workout[]; onStart: (t?: Template) => void }) {
  const plan = usePlan(7);
  const schedule = useSchedule();
  const { byId } = useExercises();
  const programs = [...new Set(templates.map((t) => t.program).filter(Boolean))] as string[];

  if (templates.length === 0) return <ImportPrompt />;

  const todayPlan = plan[0];
  const nextTrain = plan.find((p) => p.kind === 'train');
  const program = schedule.mode !== 'off' ? schedule.program ?? programs[0] : programs[0];
  const inProgram = templates.filter((t) => t.program === program);
  // Without a schedule, suggest the next workout in the first program.
  const suggestion = todayPlan?.kind === 'train' ? todayPlan.template : !plan.length && program ? nextInProgram(templates, finished, program) : undefined;

  const lastDone = (t: Template) => finished.find((w) => w.templateId === t.id);
  const preview = (t: Template) => t.items.map((i) => exerciseName(byId, i.exerciseId)).join(' · ');
  const position = (t: Template) => (t.program && t.programOrder ? ` · Day ${inProgram.findIndex((x) => x.id === t.id) + 1} of ${inProgram.length}` : '');

  if (todayPlan?.kind === 'done') {
    const w = todayPlan.workout;
    return (
      <div className="hero done">
        <div className="hero-label"><Icon name="check" size={14} /> Done today</div>
        <div className="hero-title">{todayPlan.template?.name ?? w?.name}</div>
        {w && (
          <div className="hero-meta">
            {formatDuration(new Date(w.endedAt!).getTime() - new Date(w.startedAt).getTime())} · {plural(workoutSetCount(w), 'set')}
          </div>
        )}
        {nextTrain?.template && (
          <div className="hero-meta">Next: {nextTrain.template.name}, {nextTrain.date.toLocaleDateString('en-CA', { weekday: 'long' })}</div>
        )}
      </div>
    );
  }

  if (todayPlan?.kind === 'rest') {
    const t = nextTrain?.template;
    return (
      <div className="hero rest">
        <div className="hero-label">Rest day · {program}</div>
        {t ? (
          <>
            <div className="hero-title">Next: {t.name}</div>
            <div className="hero-meta">{nextTrain!.date.toLocaleDateString('en-CA', { weekday: 'long' })} · {templateMeta(t)}</div>
            <button className="btn block" onClick={() => onStart(t)}>Train anyway</button>
          </>
        ) : (
          <div className="hero-title">Nothing planned</div>
        )}
      </div>
    );
  }

  if (suggestion) {
    const last = lastDone(suggestion);
    return (
      <div className="hero">
        <div className="hero-label">
          {todayPlan ? 'Today' : 'Up next'} · {suggestion.program}
          {position(suggestion)}
        </div>
        <div className="hero-title">{shortName(suggestion)}</div>
        <div className="hero-meta">
          {templateMeta(suggestion)}
          {last ? ` · last done ${fmtDate(last.startedAt, { month: 'short', day: 'numeric' })}` : ''}
        </div>
        <div className="hero-preview">{preview(suggestion)}</div>
        <button className="btn primary block big" onClick={() => onStart(suggestion)}>Start workout</button>
      </div>
    );
  }

  return (
    <div className="hero">
      <div className="hero-label">Ready when you are</div>
      <div className="hero-title">Pick a template below</div>
      <div className="hero-meta">Or put your templates in a program and set a schedule on the Templates tab, and the next workout will show here.</div>
    </div>
  );
}

function ImportPrompt() {
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = await restoreBackup(parseBackup(await f.text()), 'merge');
      setMsg(`Loaded. ${plural(r.added, 'item')} added.`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div className="hero">
      <div className="hero-label">Get started</div>
      <div className="hero-title">Load your program</div>
      <div className="hero-meta">
        Open your Mansour Method file to add all 8 workouts. Your next workout will then show here, ready to start.
      </div>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      <button className="btn primary block big" onClick={() => input.current?.click()}>
        Open program file
      </button>
      {msg && <p className="small">{msg}</p>}
      <a className="link small" href="#templates">Or build your own template</a>
    </div>
  );
}

function ThisWeek({ finished }: { finished: Workout[] }) {
  const { unit } = useSettings();
  const plan = usePlan(14);
  const from = weekStart(new Date());
  const days = Array.from({ length: 7 }, (_, i) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));
  const week = finished.filter((w) => new Date(w.startedAt) >= from);
  const planned = days.filter((d) => plan.some((p) => p.kind === 'train' && sameDay(p.date, d))).length;
  const sets = week.reduce((n, w) => n + workoutSetCount(w), 0);
  const volume = week.reduce((n, w) => n + workoutVolumeKg(w), 0);
  const now = new Date();
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>This week</h3>
        <span className="muted small">{fmtDate(from.toISOString(), { month: 'short', day: 'numeric' })} to {fmtDate(days[6].toISOString(), { month: 'short', day: 'numeric' })}</span>
      </div>
      <div className="week">
        {days.map((d) => {
          const done = week.some((w) => sameDay(new Date(w.startedAt), d));
          const train = plan.some((p) => p.kind === 'train' && sameDay(p.date, d));
          const cls = ['wk', done ? 'done' : train ? 'train' : '', sameDay(d, now) ? 'today' : '', d < now && !sameDay(d, now) ? 'past' : ''].join(' ');
          return (
            <div key={d.toISOString()} className={cls}>
              <span className="wk-day">{DAY[d.getDay()].slice(0, 1)}</span>
              <span className="wk-dot">{done ? <Icon name="check" size={13} /> : d.getDate()}</span>
            </div>
          );
        })}
      </div>
      <div className="tiles">
        <div>
          <strong>{week.length}{planned > 0 && <span className="muted"> / {week.length + planned}</span>}</strong>
          <span>workouts</span>
        </div>
        <div>
          <strong>{sets}</strong>
          <span>sets</span>
        </div>
        <div>
          <strong>{formatTotal(volume, unit, true)}</strong>
          <span>{unit} lifted</span>
        </div>
      </div>
    </div>
  );
}

function RecentPRs({ finished }: { finished: Workout[] }) {
  const { byId } = useExercises();
  const { unit } = useSettings();
  const list = useMemo(() => {
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const out: { id: string; ex: string; text: string; kind: PRKind; date: string }[] = [];
    for (const w of finished) {
      if (w.startedAt < since) break;
      const prs = prsInWorkout(w, finished);
      for (const e of w.entries)
        for (const s of e.sets) {
          const k = prs.get(s.id);
          if (!k) continue;
          const kind = k.includes('weight') ? 'weight' : k[0];
          out.push({ id: s.id, ex: exerciseName(byId, e.exerciseId), text: `${s.weightKg != null ? `${formatWeight(s.weightKg, unit)} ${unit}` : 'Body weight'} x ${s.reps}`, kind, date: w.startedAt });
        }
    }
    // One line per exercise: its most recent record.
    const seen = new Set<string>();
    return out.filter((p) => !seen.has(p.ex) && seen.add(p.ex)).slice(0, 4);
  }, [finished, byId, unit]);
  if (!list.length) return null;
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Recent records</h3>
        <span className="muted small">last 30 days</span>
      </div>
      <ul className="list compact">
        {list.map((p) => (
          <li key={p.id} className="pr-row">
            <span className="pr-icon"><Icon name="trophy" size={16} /></span>
            <div className="grow">
              <div className="clamp">{p.ex}</div>
              <div className="muted small">{PR_SHORT[p.kind]} · {fmtDate(p.date, { month: 'short', day: 'numeric' })}</div>
            </div>
            <strong className="pr-val">{p.text}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LastWorkout({ w }: { w: Workout }) {
  const { byId } = useExercises();
  const { unit } = useSettings();
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Last workout</h3>
        <a className="link small" href="#history">History</a>
      </div>
      <WorkoutRow w={w} byId={byId} unit={unit} onClick={() => (location.hash = 'history')} />
    </div>
  );
}

/** Shared row: date block, name, stats, exercises. Used on the Workout and History tabs. */
export function WorkoutRow({ w, byId, unit, onClick }: { w: Workout; byId: ReturnType<typeof useExercises>['byId']; unit: 'lb' | 'kg'; onClick: () => void }) {
  const d = new Date(w.startedAt);
  return (
    <button className="wrow" onClick={onClick}>
      <span className="date-block">
        <span className="db-day">{DAY[d.getDay()]}</span>
        <span className="db-num">{d.getDate()}</span>
      </span>
      <span className="grow">
        <span className="wrow-name clamp">{w.name}</span>
        <span className="wrow-stats">
          <span><Icon name="timer" size={13} /> {formatDuration(new Date(w.endedAt!).getTime() - d.getTime())}</span>
          <span>{plural(workoutSetCount(w), 'set')}</span>
          <span>{formatTotal(workoutVolumeKg(w), unit)} {unit}</span>
        </span>
        <span className="wrow-ex clamp">{w.entries.map((e) => exerciseName(byId, e.exerciseId)).join(' · ')}</span>
      </span>
      <Icon name="chevron" size={18} />
    </button>
  );
}

function QuickTemplates({ templates, finished, onStart }: { templates: Template[]; finished: Workout[]; onStart: (t: Template) => void }) {
  if (!templates.length) return null;
  const lastDone = new Map<string, string>();
  for (const w of finished) if (w.templateId && !lastDone.has(w.templateId)) lastDone.set(w.templateId, w.startedAt);
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Templates</h3>
        <a className="link small" href="#templates">Edit</a>
      </div>
      <ul className="list compact">
        {templates.map((t) => (
          <li key={t.id}>
            <button className="trow" onClick={() => onStart(t)}>
              {t.programOrder ? <span className="order">{t.programOrder}</span> : <span className="order blank"><Icon name="list" size={15} /></span>}
              <span className="grow">
                <span className="clamp trow-name">{shortName(t)}</span>
                <span className="muted small">
                  {templateMeta(t)}
                  {lastDone.get(t.id) ? ` · ${fmtDate(lastDone.get(t.id)!, { month: 'short', day: 'numeric' })}` : ''}
                </span>
              </span>
              <span className="play" aria-label={`Start ${t.name}`}><Icon name="play" size={14} /></span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
