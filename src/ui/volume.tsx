import { useMemo, useState } from 'react';
import { isWorkingSet, muscleSets, SECONDARY_SET_WEIGHT, weekStart } from '../lib/calc';
import type { Workout } from '../lib/types';
import { addDays } from '../lib/weeks';
import { BodyMap, MAPPED } from './bodyMap';
import { exerciseName, fmtDate, Icon, plural, titleCase, useExercises } from './common';

export function MuscleVolume({ workouts }: { workouts: Workout[] }) {
  const { byId } = useExercises();
  const [offset, setOffset] = useState(0); // 0 = this week
  const [picked, setPicked] = useState<string | null>(null);
  const info = (id: string) => byId.get(id);
  const thisWeek = weekStart(new Date());
  const from = addDays(thisWeek, -offset * 7);
  const to = addDays(from, 7);
  const week = useMemo(() => muscleSets(workouts, info, from, to), [workouts, byId, offset]);
  // Average of the 4 weeks before the selected one, for comparison.
  const avg = useMemo(() => muscleSets(workouts, info, addDays(from, -28), from), [workouts, byId, offset]);
  const muscles = [...new Set([...week.keys(), ...avg.keys()])].sort((a, b) => (week.get(b) ?? 0) - (week.get(a) ?? 0) || a.localeCompare(b));
  const max = Math.max(1, ...muscles.map((m) => Math.max(week.get(m) ?? 0, (avg.get(m) ?? 0) / 4)));
  const total = [...week.values()].reduce((a, b) => a + b, 0);
  // Which exercises gave the picked muscle its sets that week.
  const sources = useMemo(() => {
    if (!picked) return [];
    const n = new Map<string, number>();
    for (const w of workouts) {
      const t = new Date(w.startedAt);
      if (t < from || t >= to) continue;
      for (const e of w.entries) {
        const ex = byId.get(e.exerciseId);
        const share = ex?.primaryMuscles.includes(picked) ? 1 : ex?.secondaryMuscles.includes(picked) ? SECONDARY_SET_WEIGHT : 0;
        const sets = e.sets.filter(isWorkingSet).length * share;
        if (sets) n.set(e.exerciseId, (n.get(e.exerciseId) ?? 0) + sets);
      }
    }
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [picked, workouts, byId, offset]);
  const pick = (m: string) => setPicked(picked === m ? null : m);
  const go = (n: number) => setOffset(n);

  return (
    <div>
      <div className="panel map-panel">
        <div className="month-nav">
          <button className="icon-btn" aria-label="Previous week" onClick={() => go(offset + 1)}><Icon name="back" /></button>
          <div className="center">
            <strong>{offset === 0 ? 'This week' : offset === 1 ? 'Last week' : `Week of ${fmtDate(from.toISOString(), { month: 'short', day: 'numeric' })}`}</strong>
            <div className="muted small">{fmtDate(from.toISOString(), { month: 'short', day: 'numeric' })} to {fmtDate(addDays(to, -1).toISOString(), { month: 'short', day: 'numeric' })}</div>
          </div>
          <button className="icon-btn" aria-label="Next week" disabled={offset === 0} onClick={() => go(offset - 1)}><Icon name="chevron" /></button>
        </div>
        <BodyMap values={week} selected={picked} onPick={pick} label={offset === 0 ? 'Trained this week' : 'Trained that week'} />
        <div className="map-key small muted" aria-hidden="true">
          Fewer sets <i className="l0" /><i className="l1" /><i className="l2" /><i className="l3" /><i className="l4" /> More
        </div>
        {picked ? (
          <div className="map-pick">
            <div className="map-pick-head">
              <strong>{titleCase(picked)}</strong>
              <span className="muted small">{plural(week.get(picked) ?? 0, 'set')}, usual week {fmt((avg.get(picked) ?? 0) / 4)}</span>
              <button className="icon-btn" aria-label="Clear" onClick={() => setPicked(null)}><Icon name="close" size={16} /></button>
            </div>
            {sources.length ? (
              <ul className="plain-list small">
                {sources.map(([id, n]) => <li key={id}><span className="clamp">{exerciseName(byId, id)}</span><span className="muted">{plural(n, 'set')}</span></li>)}
              </ul>
            ) : (
              <p className="muted small">Not trained in this week.</p>
            )}
          </div>
        ) : (
          <p className="muted small map-hint">Tap a muscle to see which exercises trained it.</p>
        )}
      </div>
      {muscles.length === 0 && <p className="muted">No working sets in this period.</p>}
      {muscles.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <h3>Sets per muscle</h3>
            <span className="muted small">{fmt(total)} in total</span>
          </div>
          <ul className="vol">
            {muscles.map((m) => {
              const v = week.get(m) ?? 0;
              const a = (avg.get(m) ?? 0) / 4;
              return (
                <li key={m}>
                  <button className={`vol-row ${picked === m ? 'on' : ''}`} onClick={() => { pick(m); if (picked !== m && MAPPED.has(m)) window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                    <span className="vol-label">
                      <span>{titleCase(m)}</span>
                      <span className="muted small">{plural(v, 'set')}{a > 0 ? `, usual ${fmt(a)}` : ''}</span>
                    </span>
                    <span className="vol-track">
                      <span className="vol-bar" style={{ width: `${(v / max) * 100}%` }} />
                      {a > 0 && <span className="vol-avg" style={{ left: `${(a / max) * 100}%` }} title="4 week average" />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="muted small">The tick on each bar is your usual week: the average of the 4 weeks before.</p>
        </div>
      )}
      <p className="muted small">
        How it is counted: each working set (ticked off, not a warmup) counts as 1 set for the exercise's main muscles and half a set for the muscles it also works. Muscles come from the exercise library, or from what you chose for custom exercises.
      </p>
    </div>
  );
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
