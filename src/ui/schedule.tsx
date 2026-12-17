import { finishedWorkouts } from '../lib/workouts';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, saveSettings } from '../lib/db';
import { planDays, type PlanDay } from '../lib/schedule';
import { DEFAULT_SCHEDULE, type Schedule, type Template } from '../lib/types';
import { useSettings } from './common';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function useSchedule(): Schedule {
  return useSettings().schedule ?? DEFAULT_SCHEDULE;
}

export function usePlan(days = 7): PlanDay[] {
  const schedule = useSchedule();
  const templates = useLiveQuery(() => db.templates.toArray(), []) ?? [];
  const workouts = useLiveQuery(() => finishedWorkouts(), []) ?? [];
  return planDays(schedule, templates, workouts, new Date(), days);
}

export function ScheduleEditor({ programs }: { programs: string[] }) {
  const s = useSchedule();
  const set = (patch: Partial<Schedule>) => saveSettings({ schedule: { ...s, ...patch } });
  return (
    <div className="card form">
      <label className="inline">
        Repeat
        <select value={s.mode} onChange={(e) => set({ mode: e.target.value as Schedule['mode'], program: s.program ?? programs[0] ?? null })}>
          <option value="off">No schedule</option>
          <option value="interval">Every few days</option>
          <option value="weekdays">On set weekdays</option>
        </select>
      </label>
      {s.mode !== 'off' && (
        <>
          <label className="inline">
            Program
            <select value={s.program ?? programs[0] ?? ''} onChange={(e) => set({ program: e.target.value || null })}>
              {programs.length === 0 && <option value="">No programs yet</option>}
              {programs.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
          {s.mode === 'interval' && (
            <label className="inline">
              Train every
              <select value={s.intervalDays} onChange={(e) => set({ intervalDays: Number(e.target.value) })}>
                <option value={1}>day</option>
                <option value={2}>other day</option>
                <option value={3}>third day</option>
              </select>
            </label>
          )}
          {s.mode === 'weekdays' && (
            <div className="chips wrap">
              {DAYS.map((d, i) => (
                <button key={d} className={`chip ${s.weekdays.includes(i) ? 'on' : ''}`} onClick={() => set({ weekdays: s.weekdays.includes(i) ? s.weekdays.filter((x) => x !== i) : [...s.weekdays, i].sort() })}>
                  {d}
                </button>
              ))}
            </div>
          )}
          <p className="muted small">
            {s.mode === 'interval'
              ? 'Counts from your last workout in the program. Miss a day and the plan just moves forward; nothing is doubled up.'
              : 'Workouts in the program are given out in order on the days you pick. Miss one and you pick up where you left off on the next training day; nothing is skipped or doubled up.'}
          </p>
        </>
      )}
      {programs.length === 0 && <p className="muted small">Put templates in a program (Program and Order fields) to schedule them.</p>}
      <DeloadControl />
    </div>
  );
}

export function PlanStrip({ onStart }: { onStart: (t: Template) => void }) {
  const plan = usePlan(7);
  const s = useSchedule();
  if (!plan.length) return null;
  const today = plan[0];
  const nextTrain = plan.find((p) => p.kind === 'train');
  return (
    <div className="card">
      <div className="muted small">{s.program ?? plan.find((p) => p.template)?.template?.program}</div>
      {today.kind === 'train' && today.template && (
        <button className="btn primary block big" onClick={() => onStart(today.template!)}>
          Today: {today.template.name}
        </button>
      )}
      {today.kind === 'rest' && (
        <p>
          Rest day.{nextTrain ? ` Next: ${nextTrain.template!.name}, ${nextTrain.date.toLocaleDateString('en-CA', { weekday: 'long' })}.` : ''}
        </p>
      )}
      {today.kind === 'done' && <p className="ok">Done today: {today.template?.name ?? today.workout?.name}.</p>}
      <div className="plan">
        {plan.map((p) => (
          <div key={p.date.toISOString()} className={`plan-day ${p.kind}`}>
            <div className="small muted">{DAYS[p.date.getDay()]}</div>
            <div className="small">{p.date.getDate()}</div>
            <div className="plan-dot" title={p.template?.name ?? 'Rest'} />
          </div>
        ))}
      </div>
      {today.kind === 'rest' && nextTrain && (
        <button className="link small" onClick={() => onStart(nextTrain.template!)}>Train anyway: start {nextTrain.template!.name}</button>
      )}
    </div>
  );
}

const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A lighter week: workouts started until the end date use 10% less weight and one set fewer. */
function DeloadControl() {
  const { deloadUntil } = useSettings();
  const today = dateKey(new Date());
  const on = !!deloadUntil && today <= deloadUntil;
  const end = new Date();
  end.setDate(end.getDate() + 6);
  return (
    <div className="deload-row">
      <div className="grow">
        <div>Deload week</div>
        <div className="muted small">
          {on
            ? `On until ${new Date(deloadUntil + 'T12:00').toLocaleDateString('en-CA', { weekday: 'long', month: 'short', day: 'numeric' })}. Weights 10% under last time, one set fewer where there are 3 or more.`
            : 'A lighter 7 days when you feel run down or stalled. Your program order does not change.'}
        </div>
      </div>
      <button className={`btn small ${on ? '' : 'primary'}`} onClick={() => saveSettings({ deloadUntil: on ? null : dateKey(end) })}>
        {on ? 'End' : 'Start'}
      </button>
    </div>
  );
}
