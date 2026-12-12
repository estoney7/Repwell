import { useMemo, useState } from 'react';
import { muscleSets, weekStart } from '../lib/calc';
import type { Workout } from '../lib/types';
import { fmtDate, plural, titleCase, useExercises } from './common';

const DAY = 86400000;

export function MuscleVolume({ workouts }: { workouts: Workout[] }) {
  const { byId } = useExercises();
  const [offset, setOffset] = useState(0); // 0 = this week
  const info = (id: string) => byId.get(id);
  const thisWeek = weekStart(new Date());
  const from = new Date(thisWeek.getTime() - offset * 7 * DAY);
  const to = new Date(from.getTime() + 7 * DAY);
  const week = useMemo(() => muscleSets(workouts, info, from, to), [workouts, byId, offset]);
  // Average of the 4 weeks before the selected one, for comparison.
  const avg = useMemo(() => muscleSets(workouts, info, new Date(from.getTime() - 28 * DAY), from), [workouts, byId, offset]);
  const muscles = [...new Set([...week.keys(), ...avg.keys()])].sort((a, b) => (week.get(b) ?? 0) - (week.get(a) ?? 0) || a.localeCompare(b));
  const max = Math.max(1, ...muscles.map((m) => Math.max(week.get(m) ?? 0, (avg.get(m) ?? 0) / 4)));
  const total = [...week.values()].reduce((a, b) => a + b, 0);

  return (
    <div>
      <div className="week-nav">
        <button className="btn small" onClick={() => setOffset(offset + 1)}>Previous</button>
        <div className="center">
          <div>{offset === 0 ? 'This week' : offset === 1 ? 'Last week' : `Week of ${fmtDate(from.toISOString(), { month: 'short', day: 'numeric' })}`}</div>
          <div className="muted small">{fmtDate(from.toISOString(), { month: 'short', day: 'numeric' })} to {fmtDate(new Date(to.getTime() - DAY).toISOString(), { month: 'short', day: 'numeric' })}</div>
        </div>
        <button className="btn small" disabled={offset === 0} onClick={() => setOffset(offset - 1)}>Next</button>
      </div>
      {muscles.length === 0 && <p className="muted">No working sets in this period.</p>}
      <ul className="vol">
        {muscles.map((m) => {
          const v = week.get(m) ?? 0;
          const a = (avg.get(m) ?? 0) / 4;
          return (
            <li key={m}>
              <div className="vol-label">
                <span>{titleCase(m)}</span>
                <span className="muted small">{plural(v, 'set')}{a > 0 ? `, avg ${fmt(a)}` : ''}</span>
              </div>
              <div className="vol-track">
                <div className="vol-bar" style={{ width: `${(v / max) * 100}%` }} />
                {a > 0 && <div className="vol-avg" style={{ left: `${(a / max) * 100}%` }} title="4 week average" />}
              </div>
            </li>
          );
        })}
      </ul>
      {muscles.length > 0 && <p className="muted small">{fmt(total)} weighted sets. The tick on each bar is your average over the previous 4 weeks.</p>}
      <p className="muted small">
        How it is counted: each working set (ticked off, not a warmup) counts as 1 set for the exercise's main muscles and half a set for the muscles it also works. Muscles come from the exercise library, or from what you chose for custom exercises.
      </p>
    </div>
  );
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
