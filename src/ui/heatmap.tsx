import { useMemo, useState } from 'react';
import { isWorkingSet, weekStart } from '../lib/calc';
import type { Workout } from '../lib/types';
import { fmtDate, plural } from './common';

const DAY = 86400000;
const WEEKS = 26;
const ROWS = ['M', '', 'W', '', 'F', '', 'S'];

/** Working sets on a day sets the shade: 1 to 9, 10 to 19, 20 to 29, 30 or more. */
export const heatLevel = (sets: number) => (sets <= 0 ? 0 : sets < 10 ? 1 : sets < 20 ? 2 : sets < 30 ? 3 : 4);

/**
 * Training days over the last 6 months, one square a day, Monday at the top. Darker
 * squares are bigger days. Tap a square to see what was done.
 */
export function HeatMap({ workouts, onOpen }: { workouts: Workout[]; onOpen: (id: string) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const { days, months, trained, start } = useMemo(() => {
    const start = weekStart(new Date()).getTime() - (WEEKS - 1) * 7 * DAY;
    const days: { sets: number; ids: string[] }[] = Array.from({ length: WEEKS * 7 }, () => ({ sets: 0, ids: [] }));
    for (const w of workouts) {
      const t = new Date(w.startedAt);
      const i = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() - start) / DAY);
      if (i < 0 || i >= days.length) continue;
      days[i].sets += w.entries.reduce((n, e) => n + e.sets.filter(isWorkingSet).length, 0);
      days[i].ids.push(w.id);
    }
    // A month label over the first week that starts in that month.
    const months: (string | null)[] = Array.from({ length: WEEKS }, (_, k) => {
      const d = new Date(start + k * 7 * DAY);
      const prev = new Date(start + (k - 1) * 7 * DAY);
      return k === 0 || d.getMonth() !== prev.getMonth() ? d.toLocaleDateString('en-CA', { month: 'short' }) : null;
    });
    return { days, months, trained: days.filter((d) => d.ids.length).length, start };
  }, [workouts]);
  const today = Math.floor((Date.now() - start) / DAY);
  const p = picked != null ? days[picked] : null;
  return (
    <div className="panel heat">
      <div className="panel-head">
        <h3>Training days</h3>
        <span className="muted small">{plural(trained, 'day')} in 6 months</span>
      </div>
      <div className="heat-wrap">
        <div className="heat-rows" aria-hidden="true">
          {ROWS.map((r, i) => <span key={i}>{r}</span>)}
        </div>
        <div className="heat-main">
          <div className="heat-months" aria-hidden="true">
            {months.map((m, i) => <span key={i}>{m}</span>)}
          </div>
          <div className="heat-grid" role="grid" aria-label="Training days, last 6 months">
            {days.map((d, i) => (
              <button
                key={i}
                className={`heat-cell l${heatLevel(d.sets)} ${i === today ? 'today' : ''} ${i === picked ? 'on' : ''} ${i > today ? 'future' : ''}`}
                aria-label={`${fmtDate(new Date(start + i * DAY).toISOString())}: ${d.ids.length ? plural(d.sets, 'working set') : 'rest'}`}
                disabled={i > today}
                onClick={() => setPicked(i === picked ? null : i)}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="heat-foot small">
        {p && picked != null ? (
          <span>
            {fmtDate(new Date(start + picked * DAY).toISOString(), { weekday: 'long', month: 'short', day: 'numeric' })}:{' '}
            {p.ids.length ? (
              <button className="link-btn" onClick={() => onOpen(p.ids[0])}>{plural(p.sets, 'set')}, open</button>
            ) : (
              <span className="muted">rest day</span>
            )}
          </span>
        ) : (
          <span className="muted">Tap a day to see it</span>
        )}
        <span className="heat-legend" aria-hidden="true">
          <span className="muted">Less</span>
          {[0, 1, 2, 3, 4].map((l) => <i key={l} className={`heat-cell l${l}`} />)}
          <span className="muted">More</span>
        </span>
      </div>
    </div>
  );
}
