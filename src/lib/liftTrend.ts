// How each lift is moving (2.48): the best of the last 3 sessions against the 3 before.
// This only reads history. It does not change how 1RM, records or volume are worked out.

import { metricsFor, sessionValue, workingSetsOf, type Metric } from './trend';
import type { LoggedSet, Workout } from './types';

const DAY = 86_400_000;
/** A lift counts as current when it was trained in the last 6 weeks. */
export const CURRENT_DAYS = 42;
/** Older sessions than this are not compared. */
export const LOOK_BACK_DAYS = 180;
/** Sessions on each side of the comparison. */
export const SIDE = 3;

export type Direction = 'up' | 'steady' | 'down';

export interface LiftTrend {
  id: string;
  metric: Metric;
  /** One value per session, oldest first. */
  values: number[];
  last: string;
  direction: Direction;
  /** Best of the last 3 sessions against the 3 before, in percent. */
  pct: number;
  /** Sessions since the best value was first reached. 0 = the last one is the best. */
  sinceBest: number;
}

/** Up at 1% or more, down at 3% or more under; day to day swings in between are steady. */
export const directionOf = (pct: number): Direction => (pct >= 1 ? 'up' : pct <= -3 ? 'down' : 'steady');

/** Lifts trained lately with at least 4 sessions to compare. Weeks done light on purpose are left out. */
export function liftTrends(workouts: Workout[], now = Date.now()): LiftTrend[] {
  const since = now - LOOK_BACK_DAYS * DAY;
  const recent = workouts
    .filter((w) => w.endedAt && !w.eased && new Date(w.startedAt).getTime() >= since)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const by = new Map<string, Workout[]>();
  for (const w of recent) for (const id of new Set(w.entries.map((e) => e.exerciseId))) by.set(id, [...(by.get(id) ?? []), w]);
  const out: LiftTrend[] = [];
  for (const [id, ws] of by) {
    const sessions = ws.map((w) => ({ at: w.startedAt, sets: workingSetsOf(w, id) })).filter((s) => s.sets.length);
    if (sessions.length < SIDE + 1) continue;
    const metric = metricsFor(sessions.flatMap((s) => s.sets as LoggedSet[])).best;
    const points = sessions.map((s) => ({ at: s.at, v: sessionValue(s.sets, metric) })).filter((p) => p.v > 0);
    if (points.length < SIDE + 1) continue;
    const last = points[points.length - 1].at;
    if (now - new Date(last).getTime() > CURRENT_DAYS * DAY) continue;
    const values = points.map((p) => p.v);
    const late = Math.max(...values.slice(-SIDE));
    const before = Math.max(...values.slice(-2 * SIDE, -SIDE));
    const pct = ((late - before) / before) * 100;
    const top = Math.max(...values);
    const sinceBest = values.length - 1 - values.findIndex((v) => v >= top - 1e-6);
    out.push({ id, metric, values, last, direction: directionOf(pct), pct, sinceBest });
  }
  return out;
}
