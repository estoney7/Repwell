// "2 more reps for a record" while a set is being entered (2.48). It asks the same record
// rules used everywhere (prsForSet), one rep count at a time, so it can never disagree
// with the trophy shown after the tick.

import { addSetToRecords, prsForSet, recordsFor, type PRKind } from './calc';
import type { LoggedSet, Workout, WorkoutEntry } from './types';

export interface RecordHint {
  /** The fewest reps at this weight that beat a record. */
  reps: number;
  kinds: PRKind[];
}

/** How far above the planned reps a record is still worth mentioning. */
const REACH = 5;

export function recordHint(w: Workout, entry: WorkoutEntry, set: LoggedSet, history: Workout[]): RecordHint | null {
  if (entry.timed || set.type === 'warmup' || set.sec != null) return null;
  const prior = recordsFor(entry.exerciseId, history.filter((h) => h.startedAt < w.startedAt), w.id);
  // Sets ticked earlier today count too.
  for (const e of w.entries) {
    if (e.exerciseId !== entry.exerciseId) continue;
    let reached = false;
    for (const s of e.sets) {
      if (s.id === set.id) {
        reached = true;
        break;
      }
      addSetToRecords(prior, s);
    }
    if (reached) break;
  }
  const planned = Math.max(1, set.reps ?? 1);
  for (let reps = 1; reps <= planned + REACH; reps++) {
    const kinds = prsForSet({ ...set, reps, sec: null, done: true }, prior);
    if (kinds.length) return { reps, kinds };
  }
  return null;
}
