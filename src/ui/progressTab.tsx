import { finishedWorkouts } from '../lib/workouts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { epley1RM, formatDuration, formatTotal, formatWeight, isWorkingSet, toDisplay, weekStart, workoutSetCount, workoutVolumeKg } from '../lib/calc';
import type { LoggedSet, Template, Workout } from '../lib/types';
import { startWorkout } from '../lib/workouts';
import { exerciseName, fmtDate, Icon, plural, useExercises, useLoadFactor, useSettings } from './common';
import type { LoadFactor } from '../lib/load';
import { MonthView, RecentPRs, WorkoutRow } from './home';
import { WorkoutDetail } from './history';
import { StrengthCard } from './strength';
import { MuscleVolume } from './volume';
import { TrendChart } from './exercises';
import { ExercisePicker } from './exercisePicker';
import { PullRefresh, refreshApp } from './pullRefresh';
import { HeatMap } from './heatmap';
import { weekStreak } from '../lib/streak';
import { BodyView } from './body';
import { bodyEntries, rollingAverage, series, weightAt } from '../lib/body';
import { fmtSec } from '../lib/timed';
import { isWeightMetric, METRIC_LABEL, METRIC_SHORT, metricsFor, sessionValue, workingSetsOf, type Metric } from '../lib/trend';
import { averageMs, fmtLength, timeByWorkout } from '../lib/duration';
import { addDays, monthKey } from '../lib/weeks';
import { LiftMoves, Spark } from './liftMoves';
import { liftTrends } from '../lib/liftTrend';

type View = 'overview' | 'log' | 'lifts' | 'body' | 'muscles';
const VIEWS: [View, string][] = [['overview', 'Overview'], ['log', 'Log'], ['lifts', 'Lifts'], ['body', 'Body'], ['muscles', 'Muscles']];
const DAY = 86400000;
const WEEK = 7 * DAY;
const VIEW_KEY = 'repwell.progressView';

/** The Progress tab: overview, the workout log (calendar or list), per lift charts and muscle volume. */
export function ProgressScreen() {
  const loaded = useLiveQuery(() => finishedWorkouts(), []);
  const templates = useLiveQuery(() => db.templates.toArray(), []) ?? [];
  const workouts = loaded ?? [];
  const [view, setViewState] = useState<View>(() => (sessionStorage.getItem(VIEW_KEY) as View) || 'overview');
  const [liftId, setLiftId] = useState<string | null>(null);
  const setView = (v: View) => {
    setViewState(v);
    sessionStorage.setItem(VIEW_KEY, v);
    window.scrollTo(0, 0);
  };
  const openLift = (id: string) => {
    setLiftId(id);
    setView('lifts');
  };
  return (
    <section className="progress">
      <PullRefresh onRefresh={refreshApp} />
      <header className="screen-head">
        <h1>Progress</h1>
        {loaded && <span className="muted small">{plural(workouts.length, 'workout')} logged</span>}
      </header>
      <div className="seg sticky-seg five" role="tablist">
        {VIEWS.map(([v, label]) => (
          <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{label}</button>
        ))}
      </div>
      {view === 'body' ? (
        <BodyView />
      ) : loaded && workouts.length === 0 ? (
        <div className="panel empty-state">
          <p>Finished workouts, records and charts show up here.</p>
          <a className="btn block" href="#settings">Import history from Caliber, Strong or Hevy</a>
        </div>
      ) : (
        loaded && (
          <>
            {view === 'overview' && <Overview workouts={workouts} templates={templates} onLift={openLift} onLog={() => setView('log')} />}
            {view === 'log' && <Log workouts={workouts} templates={templates} />}
            {view === 'lifts' && <Lifts workouts={workouts} selectedId={liftId} onSelect={setLiftId} />}
            {view === 'muscles' && <MuscleVolume workouts={workouts} />}
          </>
        )
      )}
    </section>
  );
}

/* ---------- Overview ---------- */

function sumUp(ws: Workout[], factor: LoadFactor) {
  return {
    count: ws.length,
    sets: ws.reduce((n, w) => n + workoutSetCount(w), 0),
    volume: ws.reduce((n, w) => n + workoutVolumeKg(w, factor), 0),
    avgMs: averageMs(ws)
  };
}

function Delta({ now, before }: { now: number; before: number }) {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (!pct) return <span className="delta flat">same</span>;
  return <span className={`delta ${pct > 0 ? 'up' : 'down'}`}>{pct > 0 ? '+' : ''}{pct}%</span>;
}


function Overview({ workouts, templates, onLift, onLog }: { workouts: Workout[]; templates: Template[]; onLift: (id: string) => void; onLog: () => void }) {
  const { unit } = useSettings();
  const { byId } = useExercises();
  const [open, setOpen] = useState<string | null>(null);
  const [chart, setChart] = useState<'count' | 'volume'>('count');
  const factor = useLoadFactor();
  const now = Date.now();
  const last30 = sumUp(workouts.filter((w) => now - new Date(w.startedAt).getTime() < 30 * DAY), factor);
  const prev30 = sumUp(workouts.filter((w) => { const a = now - new Date(w.startedAt).getTime(); return a >= 30 * DAY && a < 60 * DAY; }), factor);
  const streak = useMemo(() => weekStreak(workouts), [workouts]);

  const weeks = 12;
  const { counts, volume, labels } = useMemo(() => {
    const start = addDays(weekStart(new Date()), -(weeks - 1) * 7);
    const counts = Array(weeks).fill(0), volume = Array(weeks).fill(0);
    for (const w of workouts) {
      // Whole weeks between Mondays, rounded, since a week with a clock change is not 7 x 24 h.
      const i = Math.round((weekStart(new Date(w.startedAt)).getTime() - start.getTime()) / WEEK);
      if (i < 0 || i >= weeks) continue;
      counts[i]++;
      volume[i] += toDisplay(workoutVolumeKg(w, factor), unit) ?? 0;
    }
    const labels = Array.from({ length: weeks }, (_, i) => fmtDate(addDays(start, i * 7).toISOString(), { month: 'short', day: 'numeric' }));
    return { counts, volume, labels };
  }, [workouts, unit, factor]);

  // Most trained lifts over the last 90 days, by working sets.
  const top = useMemo(() => {
    const since = now - 90 * DAY;
    const n = new Map<string, number>();
    for (const w of workouts) {
      if (new Date(w.startedAt).getTime() < since) break;
      for (const e of w.entries) n.set(e.exerciseId, (n.get(e.exerciseId) ?? 0) + e.sets.filter(isWorkingSet).length);
    }
    return [...n].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [workouts]);
  const openW = workouts.find((w) => w.id === open);

  return (
    <>
      <div className="panel">
        <div className="panel-head">
          <h3>Last 30 days</h3>
          <span className="muted small">vs the 30 before</span>
        </div>
        <div className="stat-grid">
          <div><span className="muted small">Workouts</span><strong>{last30.count}</strong><Delta now={last30.count} before={prev30.count} /></div>
          <div><span className="muted small">Sets</span><strong>{last30.sets}</strong><Delta now={last30.sets} before={prev30.sets} /></div>
          <div><span className="muted small">Lifted</span><strong>{formatTotal(last30.volume, unit, true)} <small>{unit}</small></strong><Delta now={last30.volume} before={prev30.volume} /></div>
          <div><span className="muted small">Avg time</span><strong>{last30.avgMs ? formatDuration(last30.avgMs) : '-'}</strong></div>
        </div>
        <div className="streak">
          <Icon name="calendar" size={16} />
          {streak ? <span><strong>{streak}</strong> {streak === 1 ? 'week' : 'weeks in a row'} with a workout</span> : <span className="muted">Log a workout this week to start a streak</span>}
        </div>
      </div>

      <LiftMoves workouts={workouts} onLift={onLift} />

      <HeatMap workouts={workouts} onOpen={setOpen} />

      <StrengthCard finished={workouts} />

      <div className="panel">
        <div className="panel-head">
          <h3>Weekly {chart === 'count' ? 'workouts' : 'volume'}</h3>
          <div className="mini-seg">
            <button className={chart === 'count' ? 'on' : ''} onClick={() => setChart('count')}>Workouts</button>
            <button className={chart === 'volume' ? 'on' : ''} onClick={() => setChart('volume')}>Volume</button>
          </div>
        </div>
        <Bars
          values={chart === 'count' ? counts : volume}
          labels={labels}
          format={chart === 'count' ? (v) => String(v) : (v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v)))}
          caption={chart === 'count' ? 'Last 12 weeks, Monday to Sunday' : `Weight x reps of working sets, in ${unit}`}
        />
      </div>

      <RecentPRs finished={workouts} limit={6} />

      <TimePerWorkout workouts={workouts} templates={templates} />

      {top.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <h3>Most trained</h3>
            <span className="muted small">last 90 days</span>
          </div>
          <ul className="list compact">
            {top.map(([id, sets]) => (
              <li key={id}>
                <button className="trow" onClick={() => onLift(id)}>
                  <span className="grow">
                    <span className="clamp trow-name">{exerciseName(byId, id)}</span>
                    <span className="muted small">{plural(sets, 'working set')}</span>
                  </span>
                  <span className="link small">Chart</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <h3>Recent workouts</h3>
          <button className="link small" onClick={onLog}>See all</button>
        </div>
        {workouts.slice(0, 3).map((w) => (
          <WorkoutRow key={w.id} w={w} byId={byId} unit={unit} onClick={() => setOpen(w.id)} />
        ))}
      </div>
      {openW && <WorkoutDetail w={openW} all={workouts} onClose={() => setOpen(null)} />}
    </>
  );
}

/** How long each workout day takes: the average of its last 6 sessions, with the range and last time. */
function TimePerWorkout({ workouts, templates }: { workouts: Workout[]; templates: Template[] }) {
  const rows = useMemo(() => timeByWorkout(workouts, templates), [workouts, templates]);
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <div className="panel time-per">
      <div className="panel-head">
        <h3>Time per workout</h3>
        <span className="muted small">average of last 6</span>
      </div>
      <ul className="list compact">
        {shown.map((r) => (
          <li key={r.key} className="tp-row">
            <span className="grow">
              <span className="clamp trow-name">{r.name}</span>
              <span className="muted small">
                {r.n === 1 ? 'Done once' : `${fmtLength(r.shortestMs)} to ${fmtLength(r.longestMs)}, last ${fmtLength(r.lastMs)}`}
              </span>
            </span>
            <strong className="tp-avg">{fmtLength(r.avgMs)}</strong>
          </li>
        ))}
      </ul>
      {rows.length > 8 && (
        <button className="link small tp-more" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${rows.length}`}</button>
      )}
      <p className="muted small tp-note">From start to finish. Workouts under 8 min or over 4 h are left out.</p>
    </div>
  );
}

export function Bars({ values, labels, format, caption }: { values: number[]; labels: string[]; format: (v: number) => string; caption: string }) {
  const max = Math.max(1, ...values);
  return (
    <figure className="bars">
      <div className="bars-row">
        {values.map((v, i) => (
          <div key={i} className={`bar-col ${i === values.length - 1 ? 'current' : ''}`} title={`${labels[i]}: ${format(v)}`}>
            <div className="bar-val small">{v ? format(v) : ''}</div>
            <div className="bar" style={{ height: `${(v / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="bars-row labels">
        {labels.map((l, i) => (
          <div key={i} className="small muted">{i % 3 === (values.length - 1) % 3 ? l : ''}</div>
        ))}
      </div>
      <figcaption className="muted small">{caption}</figcaption>
    </figure>
  );
}

/* ---------- Log ---------- */

const PAGE = 40;

function Log({ workouts, templates }: { workouts: Workout[]; templates: Template[] }) {
  const { byId } = useExercises();
  const { unit } = useSettings();
  const [mode, setMode] = useState<'list' | 'calendar'>(() => (sessionStorage.getItem('repwell.logMode') as 'list' | 'calendar') || 'list');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const more = useRef<HTMLDivElement>(null);
  const pickMode = (m: 'list' | 'calendar') => {
    setMode(m);
    sessionStorage.setItem('repwell.logMode', m);
  };

  // One lowercase string per workout to search by its name or any exercise in it.
  const text = useMemo(() => new Map(workouts.map((w) => [w.id, `${w.name} ${w.entries.map((e) => exerciseName(byId, e.exerciseId)).join(' ')}`.toLowerCase()])), [workouts, byId]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = words.length ? workouts.filter((w) => words.every((x) => text.get(w.id)!.includes(x))) : workouts;
  const monthCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of list) {
      const k = monthKey(w.startedAt);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [list]);

  useEffect(() => setShown(PAGE), [q]);
  // Render more rows as the end of the list comes into view.
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setShown((n) => n + PAGE), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [mode, list.length, shown]);

  const start = async (t?: Template) => {
    await startWorkout(t);
    location.hash = 'workout';
  };
  const openW = workouts.find((w) => w.id === open);
  let lastMonth = '';
  return (
    <>
      <div className="log-tools">
        <div className="mini-seg">
          <button className={mode === 'list' ? 'on' : ''} onClick={() => pickMode('list')}><Icon name="list" size={15} /> List</button>
          <button className={mode === 'calendar' ? 'on' : ''} onClick={() => pickMode('calendar')}><Icon name="calendar" size={15} /> Calendar</button>
        </div>
      </div>
      {mode === 'calendar' ? (
        <div className="panel">
          <MonthView finished={workouts} templates={templates} onStart={start} />
        </div>
      ) : (
        <>
          <div className="search">
            <Icon name="search" size={18} />
            <input type="search" placeholder="Search by exercise or workout" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search workouts" />
            {q && <button className="icon-btn" aria-label="Clear search" onClick={() => setQ('')}><Icon name="close" size={16} /></button>}
          </div>
          {words.length > 0 && <p className="muted small search-count">{plural(list.length, 'workout')} with "{q.trim()}"</p>}
          <ul className="list log-list">
            {list.slice(0, shown).map((w) => {
              const key = monthKey(w.startedAt);
              const head = key !== lastMonth;
              lastMonth = key;
              return (
                <li key={w.id}>
                  {head && (
                    <div className="month">
                      <h3>{fmtDate(w.startedAt, { month: 'long', year: 'numeric' })}</h3>
                      <span className="muted small">{plural(monthCount.get(key) ?? 0, 'workout')}</span>
                    </div>
                  )}
                  <WorkoutRow w={w} byId={byId} unit={unit} onClick={() => setOpen(w.id)} />
                </li>
              );
            })}
          </ul>
          {shown < list.length && <div ref={more} className="muted small load-more">Loading more...</div>}
          {list.length === 0 && <p className="muted">No workouts match.</p>}
        </>
      )}
      {openW && <WorkoutDetail w={openW} all={workouts} onClose={() => setOpen(null)} />}
    </>
  );
}

/* ---------- Lifts ---------- */

interface LiftStat {
  id: string;
  sessions: number;
  last: string;
  best1rm: number;
  bestReps: number;
  bestSec: number;
  sets: LoggedSet[];
}

const LIFT_RANGES: [number, string][] = [[90, '3 mo'], [180, '6 mo'], [365, '1 yr'], [0, 'All']];
const fmtOv = (v: number) => String(Math.round(v * 10) / 10);

function Lifts({ workouts, selectedId, onSelect }: { workouts: Workout[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const { unit } = useSettings();
  const { byId } = useExercises();
  const [chosen, setMetric] = useState<Metric | null>(null);
  const factor = useLoadFactor();
  const [q, setQ] = useState('');
  const [picking, setPicking] = useState(false);
  const [range, setRange] = useState<number>(0);
  const [showBw, setShowBw] = useState(() => localStorage.getItem('rw.liftBw') !== '0');
  const toggleBw = () => { localStorage.setItem('rw.liftBw', showBw ? '0' : '1'); setShowBw(!showBw); };
  const bodyQ = useLiveQuery(() => bodyEntries(), []);
  const bw = useMemo(() => series(bodyQ ?? [], 'weight').map((p) => ({ t: p.t, v: Number(formatWeight(p.v, unit)) })), [bodyQ, unit]);

  const stats = useMemo(() => {
    const m = new Map<string, LiftStat>();
    for (const w of workouts)
      for (const e of w.entries) {
        const work = e.sets.filter(isWorkingSet);
        if (!work.length) continue;
        const s = m.get(e.exerciseId) ?? { id: e.exerciseId, sessions: 0, last: w.startedAt, best1rm: 0, bestReps: 0, bestSec: 0, sets: [] };
        s.sessions++;
        if (w.startedAt > s.last) s.last = w.startedAt;
        s.sets.push(...work);
        for (const x of work) {
          s.best1rm = Math.max(s.best1rm, epley1RM(x.weightKg, x.reps) ?? 0);
          s.bestReps = Math.max(s.bestReps, x.reps ?? 0);
          s.bestSec = Math.max(s.bestSec, x.sec ?? 0);
        }
        m.set(e.exerciseId, s);
      }
    return [...m.values()].map((s) => ({ ...s, fits: metricsFor(s.sets) })).sort((a, b) => b.sessions - a.sessions);
  }, [workouts]);
  const selected = selectedId ?? stats[0]?.id ?? null;
  const moves = useMemo(() => new Map(liftTrends(workouts).map((t) => [t.id, t])), [workouts]);

  // Only the charts this lift has numbers for: reps for body weight, seconds for holds.
  const { can, best: fits } = stats.find((s) => s.id === selected)?.fits ?? metricsFor([]);
  const metric = chosen && can.includes(chosen) ? chosen : fits;

  const points = useMemo(() => {
    if (!selected) return [];
    return workouts
      .map((w) => {
        const v = sessionValue(workingSetsOf(w, selected), metric, factor(selected));
        return { t: new Date(w.startedAt).getTime(), v: isWeightMetric(metric) ? Number(formatWeight(v, unit)) : v };
      })
      .filter((p) => p.v > 0 && (!range || p.t >= Date.now() - range * 86_400_000))
      .sort((a, b) => a.t - b.t);
  }, [workouts, selected, metric, unit, range, factor]);

  // Strength against bodyweight: the lift divided by the weigh in nearest that session.
  const ratio = useMemo(() => {
    if (!bw.length || (metric !== '1rm' && metric !== 'heaviest')) return null;
    const rs = points.map((p) => { const b = weightAt(bw, p.t); return b ? { t: p.t, r: p.v / b, b } : null; }).filter((x): x is { t: number; r: number; b: number } => !!x);
    return rs.length ? { first: rs[0], latest: rs[rs.length - 1], n: rs.length } : null;
  }, [bw, points, metric]);
  const overlayOn = showBw && bw.length > 0;
  // Daily weight swings with water and food; the 7 day average is the line worth reading against a lift.
  const bwAvg = useMemo(() => rollingAverage(bw), [bw]);

  const best = points.length ? Math.max(...points.map((p) => p.v)) : 0;
  const latest = points[points.length - 1]?.v ?? 0;
  const first = points[0]?.v ?? 0;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shownStats = words.length ? stats.filter((s) => words.every((x) => exerciseName(byId, s.id).toLowerCase().includes(x))) : stats;
  const fmtV = (v: number) => (metric === 'time' ? fmtSec(v) : metric === 'reps' ? `${v} reps` : `${Math.round(v * 10) / 10 >= 10000 ? Math.round(v).toLocaleString('en-CA') : Math.round(v * 10) / 10} ${unit}`);

  return (
    <>
      {selected && (
        <div className="panel lift-panel">
          <div className="panel-head">
            <h3 className="clamp">{exerciseName(byId, selected)}</h3>
            <button className="link small" onClick={() => setPicking(true)}>Change</button>
          </div>
          <div className="chips metric-chips">
            {can.map((k) => (
              <button key={k} className={`chip ${metric === k ? 'on' : ''}`} onClick={() => setMetric(k)}>{METRIC_SHORT[k]}</button>
            ))}
          </div>
          <div className="chips metric-chips">
            {LIFT_RANGES.map(([r, label]) => (
              <button key={r} className={`chip ${r === range ? 'on' : ''}`} onClick={() => setRange(r)}>{label}</button>
            ))}
            {bw.length > 0 && (
              <button className={`chip bw-chip ${showBw ? 'on' : ''}`} aria-pressed={showBw} onClick={toggleBw}>Bodyweight</button>
            )}
          </div>
          {points.length < 2 ? (
            <p className="muted small">{range ? 'Fewer than 2 sessions in this range. Pick a longer one.' : 'Needs at least 2 sessions of this exercise to draw a chart.'}</p>
          ) : (
            <>
              <div className="stat-grid three">
                <div><span className="muted small">Latest</span><strong>{fmtV(latest)}</strong></div>
                <div><span className="muted small">Best</span><strong>{fmtV(best)}</strong></div>
                <div><span className="muted small">Change</span><strong className={latest >= first ? 'up-text' : 'down-text'}>{latest >= first ? '+' : ''}{metric === 'time' ? `${latest - first} s` : metric === 'reps' ? latest - first : Math.round((latest - first) * 10) / 10}</strong></div>
              </div>
              <TrendChart
                points={points}
                unit={metric === 'time' ? 'seconds' : metric === 'reps' ? 'reps' : unit}
                label={METRIC_LABEL[metric]}
                overlay={overlayOn ? { points: bwAvg, unit, label: bw.length > 3 ? 'Bodyweight, 7 day average' : 'Bodyweight' } : null}
              />
              {overlayOn && !bw.some((p) => p.t <= points[points.length - 1].t) && (
                <p className="muted small">Your weigh ins start after the last session in this range, so the bodyweight line will show once you train again.</p>
              )}
              {ratio && (
                <p className="bw-ratio small">
                  <strong>{ratio.latest.r.toFixed(2)} x bodyweight</strong>
                  <span className="muted">
                    {' '}latest {metric === '1rm' ? 'est. 1RM' : 'heaviest'} at {fmtOv(ratio.latest.b)} {unit}
                    {ratio.n > 1 && ratio.first.t !== ratio.latest.t ? `, was ${ratio.first.r.toFixed(2)} on ${fmtDate(new Date(ratio.first.t).toISOString(), { month: 'short', day: 'numeric' })}` : ''}
                  </span>
                </p>
              )}
            </>
          )}
        </div>
      )}
      <div className="panel">
        <div className="panel-head">
          <h3>Your lifts</h3>
          <span className="muted small">{stats.length}</span>
        </div>
        <div className="search">
          <Icon name="search" size={18} />
          <input type="search" placeholder="Find a lift" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a lift" />
        </div>
        <ul className="list compact lift-list">
          {shownStats.slice(0, 60).map((s) => (
            <li key={s.id}>
              <button className={`trow ${s.id === selected ? 'sel' : ''}`} onClick={() => { onSelect(s.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                <span className="grow">
                  <span className="clamp trow-name">{exerciseName(byId, s.id)}</span>
                  <span className="muted small">{plural(s.sessions, 'session')} · last {fmtDate(s.last, { month: 'short', day: 'numeric' })}</span>
                </span>
                {moves.has(s.id) && <Spark t={moves.get(s.id)!} />}
                {s.fits.best === '1rm' ? s.best1rm > 0 && <span className="lift-best"><span className="muted small">1RM</span> {formatWeight(s.best1rm, unit)}</span>
                  : s.fits.best === 'time' ? <span className="lift-best"><span className="muted small">Longest</span> {fmtSec(s.bestSec)}</span>
                  : s.bestReps > 0 && <span className="lift-best"><span className="muted small">Reps</span> {s.bestReps}</span>}
                <Icon name="chevron" size={16} />
              </button>
            </li>
          ))}
        </ul>
        {shownStats.length > 60 && <p className="muted small">Showing 60 of {shownStats.length}. Search to find the rest.</p>}
      </div>
      {picking && <ExercisePicker single title="Chart an exercise" onClose={() => setPicking(false)} onPick={([id]) => { onSelect(id); setPicking(false); }} />}
    </>
  );
}

