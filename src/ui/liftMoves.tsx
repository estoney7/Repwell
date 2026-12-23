import { useMemo, useState } from 'react';
import { liftTrends, type Direction, type LiftTrend } from '../lib/liftTrend';
import type { Workout } from '../lib/types';
import { exerciseName, InfoNote, plural, useExercises } from './common';

/** A small line of the last 10 sessions, coloured by where the lift is heading. */
export function Spark({ t }: { t: LiftTrend }) {
  const v = t.values.slice(-10);
  const W = 52, H = 20, P = 3;
  const lo = Math.min(...v), hi = Math.max(...v);
  const x = (i: number) => P + (i / (v.length - 1)) * (W - 2 * P);
  // A lift that has not moved is a flat line through the middle, not along the bottom.
  const y = (n: number) => (hi === lo ? H / 2 : H - P - ((n - lo) / (hi - lo)) * (H - 2 * P));
  return (
    <svg className={`spark ${t.direction}`} viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <polyline points={v.map((n, i) => `${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(' ')} />
      <circle cx={x(v.length - 1)} cy={y(v[v.length - 1])} r={2.4} />
    </svg>
  );
}

const GROUPS: [Direction, string][] = [['up', 'Climbing'], ['steady', 'Steady'], ['down', 'Slipping']];
const PREVIEW = 4;

/** Which lifts are going up, which have stopped, and which are dropping. Tap one for its chart. */
export function LiftMoves({ workouts, onLift }: { workouts: Workout[]; onLift: (id: string) => void }) {
  const { byId } = useExercises();
  const all = useMemo(() => liftTrends(workouts), [workouts]);
  const [picked, setPicked] = useState<Direction | null>(null);
  const [more, setMore] = useState(false);
  if (!all.length) return null;
  const inGroup = (d: Direction) => all.filter((t) => t.direction === d);
  const group = picked ?? GROUPS.find(([d]) => inGroup(d).length)![0];
  // Steady lifts: the longest without a new best first, since those are the ones to look at.
  const rows = inGroup(group).sort((a, b) => (group === 'up' ? b.pct - a.pct : group === 'down' ? a.pct - b.pct : b.sinceBest - a.sinceBest));
  const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n) < 10 ? Math.abs(n).toFixed(1).replace(/\.0$/, '') : Math.round(Math.abs(n))}%`;
  return (
    <div className="panel moves">
      <div className="panel-head">
        <h3>How your lifts are moving</h3>
        <InfoNote label="How this is worked out">Best of the last 3 sessions against the 3 before, by estimated 1RM, reps or time. Climbing is 1% or more up, slipping 3% or more down. Lighter weeks after a break or in a deload are left out.</InfoNote>
      </div>
      <div className="moves-bar" aria-hidden="true">
        {GROUPS.map(([d]) => inGroup(d).length > 0 && <i key={d} className={d} style={{ flexGrow: inGroup(d).length }} />)}
      </div>
      <div className="moves-pick" role="group" aria-label="Choose a group">
        {GROUPS.map(([d, label]) => (
          <button key={d} className={`${d} ${group === d ? 'on' : ''}`} aria-pressed={group === d} onClick={() => { setPicked(d); setMore(false); }}>
            <strong>{inGroup(d).length}</strong>
            <span>{label}</span>
          </button>
        ))}
      </div>
      {rows.length ? (
        <ul className="list compact">
          {(more ? rows : rows.slice(0, PREVIEW)).map((t) => (
            <li key={t.id}>
              <button className="trow" onClick={() => onLift(t.id)}>
                <span className="grow">
                  <span className="clamp trow-name">{exerciseName(byId, t.id)}</span>
                  <span className="muted small">
                    {t.sinceBest === 0 ? 'Best yet last session' : `Best was ${plural(t.sinceBest, 'session')} ago`}
                  </span>
                </span>
                <Spark t={t} />
                <span className={`moves-pct ${t.direction}`}>{pct(t.pct)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small moves-none">None right now.</p>
      )}
      {rows.length > PREVIEW && (
        <button className="link small" onClick={() => setMore(!more)}>{more ? 'Show less' : `Show all ${rows.length}`}</button>
      )}
    </div>
  );
}
