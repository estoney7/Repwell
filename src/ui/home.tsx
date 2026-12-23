import { BodyCard } from './body';
import { finishedWorkouts } from '../lib/workouts';
import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { formatDuration, formatTotal, muscleSets, plannedMuscles, prsInWorkout, weekStart, workoutSetCount, workoutVolumeKg, type PRKind } from '../lib/calc';
import { parseBackup, restoreBackup } from '../lib/backup';
import { nextInProgram, programRound, startWorkout, type Ease, type ProgramRound } from '../lib/workouts';
import { deloadOn } from '../lib/progression';
import { comebackFor } from '../lib/comeback';
import { setText } from '../lib/timed';
import { flameScale, weekStreak } from '../lib/streak';
import { saveSettings } from '../lib/db';
import type { Template, Workout } from '../lib/types';
import { exerciseName, fmtDate, Icon, plural, Sheet, useExercises, useLoadFactor, useNow, useSettings } from './common';
import { basisText, estimateTemplate, fmtClock, fmtLength, knownMs, roundEstimate } from '../lib/duration';
import { WorkoutDetail } from './history';
import { BackupReminder, UnlockProgram } from './unlock';
import { GymSelect } from './gyms';
import { usePlan, useSchedule } from './schedule';
import { oldestWeekOffset, weekFrom, weekLabel } from '../lib/weeks';
import { useSwipePages } from './weekSwipe';
import { BodyMap } from './bodyMap';

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PR_SHORT: Record<PRKind, string> = { weight: 'Heaviest', '1rm': 'Best 1RM', volume: 'Best set', reps: 'Most reps', time: 'Longest' };

export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const sortTemplates = (a: Template, b: Template) =>
  (a.program ?? '~').localeCompare(b.program ?? '~') || (a.programOrder ?? 0) - (b.programOrder ?? 0) || a.name.localeCompare(b.name);

/** The Workout tab when no workout is running: what to do today, this week, and recent results. */
export function HomeScreen({ onStart }: { onStart: (w: Workout) => void }) {
  const templatesQ = useLiveQuery(() => db.templates.toArray(), []);
  const finishedQ = useLiveQuery(() => finishedWorkouts(), []);
  const templates = (templatesQ ?? []).filter((t) => !t.archived).sort(sortTemplates);
  const finished = finishedQ ?? [];
  const loaded = templatesQ !== undefined && finishedQ !== undefined;
  const start = async (t?: Template, ease?: Ease | 'none') => onStart(await startWorkout(t, ease));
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
          <BackupReminder />
          <ThisWeek finished={finished} templates={templates} onStart={start} />
          <button className="btn block quiet" onClick={() => start()}>
            <Icon name="plus" size={18} /> Start an empty workout
          </button>
          <BodyCard />
          {finished[0] && <LastWorkout w={finished[0]} />}
          <QuickTemplates templates={templates} finished={finished} onStart={start} />
        </>
      )}
    </section>
  );
}

/** "Day 3: Back" shows as "Back" next to its number badge. */
export const shortName = (t: Template) => (t.program && t.programOrder ? t.name.replace(/^day\s*\d+\s*[:.-]\s*/i, '') || t.name : t.name);

/** "Back and Biceps (Strength)": the big title, and the part in brackets as a small tag beside it. */
export function splitTitle(name: string): { main: string; tag: string | null } {
  const m = /^(.*\S)\s*\(([^()]{1,24})\)$/.exec(name.trim());
  return m ? { main: m[1], tag: m[2] } : { main: name, tag: null };
}

function HeroTitle({ name, lead }: { name: string; lead?: string }) {
  const { main, tag } = splitTitle(name);
  return (
    <div className="hero-title">
      {lead && <span className="hero-lead">{lead} </span>}
      {main}
      {tag && <> <span className="hero-tag">{tag}</span></>}
    </div>
  );
}

function templateMeta(t: Template) {
  const sets = t.items.reduce((n, i) => n + i.sets.length, 0);
  return `${plural(t.items.length, 'exercise')} · ${plural(sets, 'set')}`;
}

function Hero({ templates, finished, onStart }: { templates: Template[]; finished: Workout[]; onStart: (t?: Template, ease?: Ease | 'none') => void }) {
  const plan = usePlan(7);
  const { deloadUntil } = useSettings();
  const [fullWeights, setFullWeights] = useState(false);
  const deload = deloadOn(deloadUntil);
  // Each program day eases back in the first time it comes up after a break (2.47).
  const backFor = (t: Template) => (deload ? null : comebackFor(t, finished));
  const easeFor = (t: Template): Ease | 'none' => (deload ? 'deload' : backFor(t) && !fullWeights ? 'comeback' : 'none');
  const easeNote = (t: Template) => {
    const comeback = backFor(t);
    if (!deload && !comeback) return null;
    const daysOff = comeback?.daysOff ?? 0;
    const lead = comeback?.first ? `Back after ${daysOff} days.` : `First time on this day since your ${daysOff} days off.`;
    return (
    <div className="hero-ease">
      {deload
        ? `Deload week until ${new Date(deloadUntil + 'T12:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'short', day: 'numeric' })}: weights 10% under last time, one set fewer where there are 3 or more.`
        : fullWeights
          ? `${lead} Using your full weights from last time.`
          : `${lead} Weights start 10% under last time so you can ease back in.`}
      {deload ? (
        <button className="link-btn" onClick={() => saveSettings({ deloadUntil: null })}>End the deload now</button>
      ) : (
        <button className="link-btn" onClick={() => setFullWeights(!fullWeights)}>{fullWeights ? 'Ease back in instead' : 'Use full weights'}</button>
      )}
    </div>
    );
  };
  const [pickedId, setPickedId] = useState<string>();
  const swipe = useRef<{ x: number; y: number }>();
  const schedule = useSchedule();
  const { byId } = useExercises();
  const programs = [...new Set(templates.map((t) => t.program).filter(Boolean))] as string[];

  if (templates.length === 0) return <ImportPrompt />;

  const todayPlan = plan[0];
  const nextTrain = plan.find((p) => p.kind === 'train');
  const program = schedule.mode !== 'off' ? schedule.program ?? programs[0] : programs[0];
  const inProgram = templates.filter((t) => t.program === program).sort((a, b) => (a.programOrder ?? 999) - (b.programOrder ?? 999));
  // Without a schedule, suggest the next workout in the first program.
  const suggestion = todayPlan?.kind === 'train' ? todayPlan.template : !plan.length && program ? nextInProgram(templates, finished, program) : undefined;

  const lastDone = (t: Template) => finished.find((w) => w.templateId === t.id);
  const preview = (t: Template) => t.items.map((i) => exerciseName(byId, i.exerciseId)).join(' · ');
  const round = program ? programRound(templates, finished, program) : null;
  const doneIds = new Set(round?.days.filter((d) => d.done).map((d) => d.template.id) ?? []);
  const position = (t: Template) => (t.program && t.programOrder ? ` · Day ${inProgram.findIndex((x) => x.id === t.id) + 1} of ${inProgram.length}` : '');

  if (todayPlan?.kind === 'done') {
    const w = todayPlan.workout;
    return (
      <div className="hero done">
        <div className="hero-top">
          <div className="grow">
            <div className="hero-label"><Icon name="check" size={14} /> Done today</div>
            <HeroTitle name={todayPlan.template ? shortName(todayPlan.template) : w?.name ?? ''} />
            {w && (
              <div className="hero-meta">
                {knownMs(w) != null && `${formatDuration(knownMs(w)!)} · `}{plural(workoutSetCount(w), 'set')}
              </div>
            )}
            {nextTrain?.template && (
              <div className="hero-meta">Next: {nextTrain.template.name}, {nextTrain.date.toLocaleDateString('en-CA', { weekday: 'long' })}</div>
            )}
          </div>
          {w && <BodyMap className="mini" values={muscleSets([w], (id) => byId.get(id), new Date(0), new Date(8e15))} />}
        </div>
        {round && <RoundLine round={round} />}
      </div>
    );
  }

  if (todayPlan?.kind === 'rest') {
    const t = nextTrain?.template;
    return (
      <div className="hero rest">
        <div className="hero-label"><span>Rest day</span>{round && <RoundLine round={round} />}</div>
        {t ? (
          <>
            <div className="hero-top">
              <div className="grow">
                <HeroTitle lead="Next:" name={shortName(t)} />
                <div className="hero-meta">{nextTrain!.date.toLocaleDateString('en-CA', { weekday: 'long' })} · {templateMeta(t)}</div>
                <FinishTime t={t} finished={finished} />
              </div>
              <PlannedMap t={t} />
            </div>
            {easeNote(t)}
            <button className="btn block" onClick={() => onStart(t, easeFor(t))}>Train anyway</button>
          </>
        ) : (
          <div className="hero-title">Nothing planned</div>
        )}
      </div>
    );
  }

  if (suggestion) {
    // The suggested day is the default; tap a day chip or swipe the card to pick another.
    const canPick = !!suggestion.program && inProgram.length > 1 && inProgram.some((t) => t.id === suggestion.id);
    const picked = (canPick && inProgram.find((t) => t.id === pickedId)) || suggestion;
    const isSuggested = picked.id === suggestion.id;
    const last = lastDone(picked);
    const idx = inProgram.findIndex((t) => t.id === picked.id);
    const step = (d: number) => {
      const next = inProgram[(idx + d + inProgram.length) % inProgram.length];
      if (next) setPickedId(next.id);
    };
    return (
      <div
        className="hero"
        onTouchStart={(e) => canPick && (swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          const s0 = swipe.current;
          swipe.current = undefined;
          if (!s0) return;
          const dx = e.changedTouches[0].clientX - s0.x;
          const dy = e.changedTouches[0].clientY - s0.y;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
        }}
      >
        <div className="hero-label">
          <span>{isSuggested ? (todayPlan ? 'Today' : 'Up next') : 'Your pick'}{position(picked)}</span>
          {round && <RoundLine round={round} />}
        </div>
        <div className="hero-top">
          <div className="grow">
            <HeroTitle name={shortName(picked)} />
          </div>
          <PlannedMap t={picked} />
        </div>
        <HeroNumbers t={picked} finished={finished} last={last} />
        <div className="hero-preview">{preview(picked)}</div>
        {canPick && (
          <div className="day-pick" role="radiogroup" aria-label="Choose a day">
            {inProgram.map((t, i) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={t.id === picked.id}
                aria-label={`Day ${i + 1}: ${shortName(t)}${doneIds.has(t.id) ? ', done this round' : ''}${t.id === suggestion.id ? ', suggested' : ''}`}
                className={`day-chip ${t.id === picked.id ? 'on' : ''} ${t.id === suggestion.id ? 'sug' : ''} ${doneIds.has(t.id) ? 'done' : ''}`}
                onClick={() => setPickedId(t.id)}
              >
                {i + 1}
              </button>
            ))}
          </div>
        )}
        {canPick && !isSuggested && (
          <div className="day-pick-note">
            <button className="link-btn" onClick={() => setPickedId(undefined)}>Back to {todayPlan ? "today's" : 'the suggested'} day {inProgram.findIndex((t) => t.id === suggestion.id) + 1}</button>
          </div>
        )}
        {easeNote(picked)}
        <button className="btn primary block big" onClick={() => onStart(picked, easeFor(picked))}>Start {isSuggested ? 'workout' : `day ${idx + 1}`}</button>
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

/** The muscles a day trains, on a small figure. */
function PlannedMap({ t }: { t: Template }) {
  const { byId } = useExercises();
  const values = useMemo(() => plannedMuscles(t.items, (id) => byId.get(id)), [t, byId]);
  return values.size ? <BodyMap className="mini" values={values} label={`${shortName(t)} trains`} /> : null;
}

/** "Round 4", with a tap for the list of days and when each was done. The day buttons show the ticks. */
function RoundLine({ round }: { round: ProgramRound }) {
  const [open, setOpen] = useState(false);
  const done = round.days.filter((d) => d.done).length;
  const total = round.days.length;
  return (
    <>
      <button className="round-line" onClick={() => setOpen(true)} aria-label={`Round ${round.number}, ${done} of ${total} days done. Show the round.`}>
        Round {round.number} <Icon name="chevron" size={13} />
      </button>
      {open && (
        <Sheet title={`Round ${round.number}`} onClose={() => setOpen(false)}>
          <p className="muted small">Each day counts once a round. A new round starts when all {total} are done, or when you repeat a day.</p>
          <ul className="list round-list">
            {round.days.map((d, i) => (
              <li key={d.template.id} className={`round-day ${d.done ? 'done' : ''} ${d.template.id === round.next.id ? 'next' : ''}`}>
                <span className="round-num">{d.done ? <Icon name="check" size={16} /> : i + 1}</span>
                <span className="grow">
                  <span className="round-name">{shortName(d.template)}</span>
                  <span className="muted small">
                    {d.done
                      ? `Done ${fmtDate(d.done.startedAt, { weekday: 'short', month: 'short', day: 'numeric' })}`
                      : d.template.id === round.next.id
                        ? 'Up next'
                        : 'To do'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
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
      <div className="hero-title">Unlock your program</div>
      <div className="hero-meta">Type your unlock code to add all 8 Mansour Method workouts. Your next workout will then show here, ready to start.</div>
      <UnlockProgram />
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      <div className="hero-links">
        <a className="link small" href="#settings">Restore or import history</a>
        <a className="link small" href="#templates">Build your own template</a>
      </div>
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}

type PlanList = ReturnType<typeof usePlan>;

/** How much of a template-based workout was ticked off, 0 to 1. */
function completion(w: Workout, templates: Template[]) {
  const t = templates.find((x) => x.id === w.templateId);
  if (!t) return 1;
  const planned = t.items.reduce((n, i) => n + i.sets.length, 0);
  const done = w.entries.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0);
  return planned ? Math.min(1, done / planned) : 1;
}

const LEGS = ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'];
const PUSH = ['chest', 'shoulders', 'triceps'];
const PULL = ['lats', 'middle back', 'lower back', 'biceps', 'forearms', 'traps'];
type Region = 'legs' | 'push' | 'pull' | 'core';
/** The body regions a workout mostly trained, for the coloured dots under each calendar day. */
function regions(ws: Workout[], byId: ReturnType<typeof useExercises>['byId']): Region[] {
  const count: Record<Region, number> = { legs: 0, push: 0, pull: 0, core: 0 };
  for (const w of ws)
    for (const e of w.entries) {
      const m = byId.get(e.exerciseId)?.primaryMuscles[0] ?? '';
      const r: Region = LEGS.includes(m) ? 'legs' : PUSH.includes(m) ? 'push' : PULL.includes(m) ? 'pull' : 'core';
      count[r] += e.sets.length;
    }
  const total = Object.values(count).reduce((a, b) => a + b, 0);
  return (Object.keys(count) as Region[]).filter((r) => total && count[r] / total >= 0.25);
}

export function DayDot({ d, finished, plan, templates, selected, onPick, compact = false }: { d: Date; finished: Workout[]; plan: PlanList; templates: Template[]; selected: boolean; onPick: () => void; compact?: boolean }) {
  const now = new Date();
  const logged = finished.filter((w) => sameDay(new Date(w.startedAt), d));
  const train = !logged.length && plan.some((p) => p.kind === 'train' && sameDay(p.date, d));
  const share = logged.length ? Math.max(...logged.map((w) => completion(w, templates))) : 0;
  const partial = logged.length > 0 && share < 0.999;
  const { byId } = useExercises();
  const dots = regions(logged, byId);
  const cls = ['wk', logged.length ? (partial ? 'partial' : 'done') : train ? 'train' : '', sameDay(d, now) ? 'today' : '', d < now && !sameDay(d, now) ? 'past' : '', selected ? 'sel' : ''].join(' ');
  return (
    <button className={cls} onClick={onPick} aria-label={`${d.toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' })}${logged.length ? ', workout logged' : train ? ', workout planned' : ''}`} aria-pressed={selected}>
      {!compact && <span className="wk-day">{DAY[d.getDay()].slice(0, 1)}</span>}
      <span className="wk-dot" style={partial ? ({ '--share': `${Math.round(share * 360)}deg` } as React.CSSProperties) : undefined}>
        {logged.length && !partial ? <Icon name="check" size={13} /> : d.getDate()}
      </span>
      <span className="wk-tags">{dots.map((r) => <i key={r} className={`tag-${r}`} />)}</span>
    </button>
  );
}

/** What happened, or is planned, on one day: logged workouts open for viewing and editing. */
export function DayDetail({ d, finished, plan, templates, onStart }: { d: Date; finished: Workout[]; plan: PlanList; templates: Template[]; onStart: (t?: Template) => void }) {
  // Only one workout runs at a time, so from the Progress calendar this goes to the running one.
  const running = useLiveQuery(() => db.workouts.filter((w) => w.endedAt == null).count(), []);
  const { byId } = useExercises();
  const { unit } = useSettings();
  const [open, setOpen] = useState<string | null>(null);
  const logged = finished.filter((w) => sameDay(new Date(w.startedAt), d));
  const planned = plan.find((p) => sameDay(p.date, d));
  const now = new Date();
  const future = d > now && !sameDay(d, now);
  const openW = finished.find((w) => w.id === open);
  return (
    <div className="day-detail">
      <div className="day-title">{sameDay(d, now) ? 'Today' : d.toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      {logged.map((w) => {
        const share = completion(w, templates);
        return (
          <div key={w.id}>
            <WorkoutRow w={w} byId={byId} unit={unit} onClick={() => setOpen(w.id)} />
            {share < 0.999 && <div className="partial-note">{Math.round(share * 100)}% of the planned sets done</div>}
          </div>
        );
      })}
      {!logged.length && planned?.kind === 'train' && planned.template && (
        <div className="trow static">
          <span className="order">{(planned.template.program && planned.template.programOrder) || <Icon name="list" size={15} />}</span>
          <span className="grow">
            <span className="trow-name clamp">{shortName(planned.template)}</span>
            <span className="muted small">Planned · {templateMeta(planned.template)}</span>
          </span>
          <button className="btn small primary" onClick={() => onStart(planned.template)}>{running ? 'Open running workout' : 'Start'}</button>
        </div>
      )}
      {!logged.length && planned?.kind !== 'train' && (
        <p className="muted small day-empty">{planned?.kind === 'rest' ? 'Rest day.' : future ? 'Nothing planned.' : 'No workout logged.'}</p>
      )}
      {openW && <WorkoutDetail w={openW} all={finished} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** A flame next to This week that grows with the weeks in a row trained; it flickers unless Reduce Motion is on. */
function StreakFlame({ weeks }: { weeks: number }) {
  return (
    <span className="streak-flame" title={`${weeks} ${weeks === 1 ? 'week' : 'weeks'} in a row`} aria-label={`${weeks} ${weeks === 1 ? 'week' : 'weeks'} in a row with a workout`}>
      <svg viewBox="0 0 24 30" width="18" height="22" style={{ transform: `scale(${flameScale(weeks)})` }} aria-hidden="true">
        <defs>
          <linearGradient id="fl-g" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor="#ff5a1f" />
            <stop offset="0.6" stopColor="#ff9f1c" />
            <stop offset="1" stopColor="#ffd166" />
          </linearGradient>
        </defs>
        <path className="fl-outer" d="M12 1c1 5 6 8 7 14a8 8 0 1 1-16 0c0-4 2-6 4-8 0 3 1 4 2 5 0-4 1-8 3-11z" fill="url(#fl-g)" />
        <path className="fl-inner" d="M12 14c1 3 4 4 4 8a4 4 0 1 1-8 0c0-2 1-3 2-4 0 1 1 2 1 2 0-2 0-4 1-6z" fill="#fff3c4" />
      </svg>
      <span className="streak-n">{weeks}</span>
      <span className="streak-u">{weeks === 1 ? 'wk' : 'wks'}</span>
    </span>
  );
}

function ThisWeek({ finished, templates, onStart }: { finished: Workout[]; templates: Template[]; onStart: (t?: Template) => void }) {
  const { unit } = useSettings();
  const plan = usePlan(14);
  // 0 is this week, -1 last week; swipe the strip to move. Next week is as far ahead as the plan reaches.
  const [offset, setOffset] = useState(0);
  const oldest = useMemo(() => oldestWeekOffset(finished), [finished]);
  const from = weekFrom(offset);
  const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7);
  const days = Array.from({ length: 7 }, (_, i) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));
  const week = finished.filter((w) => { const d = new Date(w.startedAt); return d >= from && d < to; });
  const today = startOfDay(new Date());
  const planned = days.filter((d) => d >= today && !week.some((w) => sameDay(new Date(w.startedAt), d)) && plan.some((p) => p.kind === 'train' && sameDay(p.date, d))).length;
  const sets = week.reduce((n, w) => n + workoutSetCount(w), 0);
  const factor = useLoadFactor();
  const volume = week.reduce((n, w) => n + workoutVolumeKg(w, factor), 0);
  const [picked, setPicked] = useState<Date | null>(null);
  const [month, setMonth] = useState(false);
  const streak = useMemo(() => weekStreak(finished), [finished]);
  const can = (dir: 1 | -1) => (dir > 0 ? offset < 1 : offset > oldest);
  const go = (n: number) => { setOffset(n); setPicked(null); };
  const swipe = useSwipePages((dir) => go(offset + dir), can);
  return (
    <div className="panel">
      <div className="panel-head">
        <h3 aria-live="polite">{weekLabel(offset)}</h3>
        {offset === 0 && streak > 0 && <StreakFlame weeks={streak} />}
        <span className="head-links">
          {offset !== 0 && <button className="link small" onClick={() => go(0)}>Today</button>}
          <button className="link small" onClick={() => setMonth(true)} aria-label="Open the month calendar">
            <Icon name="calendar" size={16} /> Month
          </button>
        </span>
      </div>
      <div className="wk-swipe" ref={swipe} aria-label="Swipe left or right to change the week">
        <div className="wk-slide">
          <div className="week">
            {days.map((d) => (
              <DayDot key={d.toISOString()} d={d} finished={finished} plan={plan} templates={templates} selected={!!picked && sameDay(picked, d)} onPick={() => setPicked(picked && sameDay(picked, d) ? null : d)} />
            ))}
          </div>
          {picked ? <DayDetail d={picked} finished={finished} plan={plan} templates={templates} onStart={onStart} /> : <Legend hint={oldest < 0 || offset !== 0 ? 'Tap a day or swipe' : undefined} />}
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
      </div>
      {month && <MonthSheet finished={finished} templates={templates} onStart={onStart} onClose={() => setMonth(false)} />}
    </div>
  );
}

export function Legend({ hint = 'Tap a day' }: { hint?: string }) {
  return (
    <div className="legend">
      <span><i className="tag-legs" /> Legs</span>
      <span><i className="tag-push" /> Push</span>
      <span><i className="tag-pull" /> Pull</span>
      <span><i className="tag-core" /> Core, other</span>
      <span className="muted">{hint}</span>
    </div>
  );
}

/** Month grid with arrows, totals for the month, and the picked day's workouts. */
export function MonthView({ finished, templates, onStart }: { finished: Workout[]; templates: Template[]; onStart?: (t?: Template) => void }) {
  const { unit } = useSettings();
  const plan = usePlan(60);
  const now = new Date();
  const [anchor, setAnchor] = useState(new Date(now.getFullYear(), now.getMonth(), 1));
  const [picked, setPicked] = useState<Date>(now);
  const first = weekStart(anchor);
  const cells = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i)).filter(
    (d, i) => i < 35 || d.getMonth() === anchor.getMonth()
  );
  const factor = useLoadFactor();
  const inMonth = finished.filter((w) => { const d = new Date(w.startedAt); return d.getMonth() === anchor.getMonth() && d.getFullYear() === anchor.getFullYear(); });
  const shift = (n: number) => setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + n, 1));
  return (
    <>
      <div className="month-nav">
        <button className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}><Icon name="back" /></button>
        <strong>{anchor.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })}</strong>
        <button className="icon-btn" aria-label="Next month" onClick={() => shift(1)}><Icon name="chevron" /></button>
      </div>
      <div className="month-grid head">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <div className="month-grid">
        {cells.map((d) => (
          <div key={d.toISOString()} className={d.getMonth() === anchor.getMonth() ? '' : 'other'}>
            <DayDot compact d={d} finished={finished} plan={plan} templates={templates} selected={sameDay(d, picked)} onPick={() => setPicked(d)} />
          </div>
        ))}
      </div>
      <Legend />
      <div className="tiles month-tiles">
        <div><strong>{inMonth.length}</strong><span>workouts</span></div>
        <div><strong>{inMonth.reduce((n, w) => n + workoutSetCount(w), 0)}</strong><span>sets</span></div>
        <div><strong>{formatTotal(inMonth.reduce((n, w) => n + workoutVolumeKg(w, factor), 0), unit, true)}</strong><span>{unit} lifted</span></div>
      </div>
      <DayDetail d={picked} finished={finished} plan={plan} templates={templates} onStart={(t) => onStart?.(t)} />
    </>
  );
}

export function MonthSheet({ finished, templates, onStart, onClose }: { finished: Workout[]; templates: Template[]; onStart?: (t?: Template) => void; onClose: () => void }) {
  return (
    <Sheet title="Calendar" onClose={onClose}>
      <MonthView finished={finished} templates={templates} onStart={(t) => { onClose(); onStart?.(t); }} />
    </Sheet>
  );
}

export function RecentPRs({ finished, limit = 4 }: { finished: Workout[]; limit?: number }) {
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
          out.push({ id: s.id, ex: exerciseName(byId, e.exerciseId), text: setText(s, unit, { bw: 'Body weight' }), kind, date: w.startedAt });
        }
    }
    // One line per exercise: its most recent record.
    const seen = new Set<string>();
    return out.filter((p) => !seen.has(p.ex) && seen.add(p.ex)).slice(0, limit);
  }, [finished, byId, unit, limit]);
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
        <a className="link small" href="#progress">All workouts</a>
      </div>
      <WorkoutRow w={w} byId={byId} unit={unit} onClick={() => (location.hash = 'progress')} />
    </div>
  );
}

/** Shared row: date block, name, stats, exercises. Used on the Workout and History tabs. */
export function WorkoutRow({ w, byId, unit, onClick }: { w: Workout; byId: ReturnType<typeof useExercises>['byId']; unit: 'lb' | 'kg'; onClick: () => void }) {
  const factor = useLoadFactor();
  const d = new Date(w.startedAt);
  const ms = knownMs(w);
  return (
    <button className="wrow" onClick={onClick}>
      <span className="date-block">
        <span className="db-day">{DAY[d.getDay()]}</span>
        <span className="db-num">{d.getDate()}</span>
      </span>
      <span className="grow">
        <span className="wrow-name clamp">{w.name}</span>
        <span className="wrow-stats">
          {ms != null && <span><Icon name="timer" size={13} /> {formatDuration(ms)}</span>}
          <span>{plural(workoutSetCount(w), 'set')}</span>
          <span>{formatTotal(workoutVolumeKg(w, factor), unit)} {unit}</span>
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
  const lengths = new Map<string, string>();
  for (const t of templates) {
    const e = estimateTemplate(t, finished);
    if (e) lengths.set(t.id, fmtLength(roundEstimate(e.ms)));
  }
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
              {t.program && t.programOrder ? <span className="order">{t.programOrder}</span> : <span className="order blank"><Icon name="list" size={15} /></span>}
              <span className="grow">
                <span className="clamp trow-name">{shortName(t)}</span>
                <span className="muted small clamp">
                  {plural(t.items.reduce((n, i) => n + i.sets.length, 0), 'set')}
                  {lengths.get(t.id) ? ` · ${lengths.get(t.id)}` : ''}
                  {lastDone.get(t.id) ? ` · last ${fmtDate(lastDone.get(t.id)!, { month: 'short', day: 'numeric' })}` : ''}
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

/** Length, sets and exercises as big numbers, then when it would end and when it was last done. */
function HeroNumbers({ t, finished, last }: { t: Template; finished: Workout[]; last?: Workout }) {
  const now = useNow(30_000);
  const est = useMemo(() => estimateTemplate(t, finished), [t, finished]);
  const min = est ? Math.round(roundEstimate(est.ms) / 60_000) : 0;
  const sets = t.items.reduce((n, i) => n + i.sets.length, 0);
  return (
    <>
      <div className="hero-nums">
        {est && (
          <div aria-label={`About ${fmtLength(roundEstimate(est.ms))}`}>
            <strong>{min >= 60 ? <>{Math.floor(min / 60)}<small>h</small>{min % 60 ? <> {min % 60}<small>m</small></> : ''}</> : min}</strong>
            <span>{min >= 60 ? 'about' : 'min, about'}</span>
          </div>
        )}
        <div><strong>{sets}</strong><span>{sets === 1 ? 'set' : 'sets'}</span></div>
        <div><strong>{t.items.length}</strong><span>{t.items.length === 1 ? 'exercise' : 'exercises'}</span></div>
      </div>
      <div className="hero-meta split">
        {est && <span className="nowrap">Done by {fmtClock(now + est.ms)}{est.basis !== 'history' && `, ${basisText(est)}`}</span>}
        {last && <span className="nowrap">Last done {fmtDate(last.startedAt, { month: 'short', day: 'numeric' })}</span>}
      </div>
    </>
  );
}

/** "About 55 min · done by 7:40 p.m." under the day, before Start. Updates every 30 s. */
function FinishTime({ t, finished }: { t: Template; finished: Workout[] }) {
  const now = useNow(30_000);
  const est = useMemo(() => estimateTemplate(t, finished), [t, finished]);
  if (!est) return null;
  const ms = roundEstimate(est.ms);
  return (
    <div className="hero-finish">
      <Icon name="timer" size={15} />
      <span>
        <strong>About {fmtLength(ms)}</strong> <span className="nowrap">done by {fmtClock(now + est.ms)}</span>
        <span className="hero-finish-basis">{basisText(est)}</span>
      </span>
    </div>
  );
}
