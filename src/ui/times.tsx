import { useState } from 'react';
import { formatDuration } from '../lib/calc';
import { dateField, timeField, timesFrom } from '../lib/times';

/**
 * Date, start and finish of a workout. Calls onChange with real times as soon as they are
 * usable, and with an error when they are not (nothing is changed then).
 */
export function TimesEditor({ startedAt, endedAt, onChange }: { startedAt: string; endedAt: string | null; onChange: (t: { startedAt: string; endedAt: string } | null) => void }) {
  const [first] = useState({ date: dateField(startedAt), start: timeField(startedAt), finish: endedAt ? timeField(endedAt) : '', startedAt, endedAt });
  const [v, setV] = useState({ date: first.date, start: first.start, finish: first.finish });
  const check = (x: typeof v) => {
    const t = timesFrom(x.date, x.start, x.finish);
    if (!t) return { t: null, err: 'Fill in the date and the start time.' };
    // Untouched fields keep their exact time, seconds and all.
    if (x.date === first.date && x.start === first.start) t.startedAt = first.startedAt;
    if (x.date === first.date && x.finish === first.finish && x.start === first.start && first.endedAt) t.endedAt = first.endedAt;
    if (!x.finish) t.endedAt = t.startedAt;
    if (new Date(t.endedAt).getTime() > Date.now() + 60_000) return { t: null, err: 'That is in the future.' };
    return { t, err: '' };
  };
  const set = (patch: Partial<typeof v>) => {
    const next = { ...v, ...patch };
    setV(next);
    onChange(check(next).t);
  };
  const { t, err } = check(v);
  const ms = t ? new Date(t.endedAt).getTime() - new Date(t.startedAt).getTime() : 0;
  return (
    <div className="times">
      <label>
        Date
        <input type="date" value={v.date} max={dateField(new Date().toISOString())} onChange={(e) => set({ date: e.target.value })} />
      </label>
      <div className="two">
        <label>
          Started
          <input type="time" value={v.start} onChange={(e) => set({ start: e.target.value })} />
        </label>
        <label>
          Finished
          <input type="time" value={v.finish} onChange={(e) => set({ finish: e.target.value })} />
        </label>
      </div>
      <p className={`small ${err ? 'warn' : 'muted'}`} role={err ? 'alert' : undefined}>
        {err || (ms > 0 ? `${formatDuration(ms)} long.` : 'Length not known, so it is left out of time averages.')}
      </p>
    </div>
  );
}
