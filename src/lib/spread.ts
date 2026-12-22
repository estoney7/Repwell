// Changing the weight on one set and carrying it to the sets still to do (2.47).

import type { LoggedSet, SetType } from './types';

export interface SpreadOffer {
  /** same: every set left gets this weight. shift: the sets differ, so each moves by the same amount. */
  mode: 'same' | 'shift';
  /** The new weight (same) or the change (shift), in kg. */
  kg: number;
  /** The new weight for each set left, by set id. */
  to: Map<string, number>;
}

const group = (t: SetType) => (t === 'warmup' || t === 'drop' ? t : 'work');
const close = (a: number, b: number) => Math.abs(a - b) < 0.01;

/**
 * What to offer after the weight of set `setId` was changed from `fromKg`. Only later sets
 * not yet ticked off count, and warm ups and drop sets are kept apart from working sets.
 * When the sets left all had the old weight they get the new one; when they were planned at
 * different weights (a pyramid), each moves up or down by the same amount instead.
 */
export function spreadOffer(sets: LoggedSet[], setId: string, fromKg: number | null): SpreadOffer | null {
  const i = sets.findIndex((s) => s.id === setId);
  const now = sets[i]?.weightKg;
  if (now == null || (fromKg != null && close(now, fromKg))) return null;
  const left = sets.slice(i + 1).filter((s) => !s.done && group(s.type) === group(sets[i].type));
  const planned = left.filter((s) => s.weightKg != null);
  if (fromKg != null && planned.some((s) => !close(s.weightKg!, fromKg) && !close(s.weightKg!, now))) {
    const kg = now - fromKg;
    return { mode: 'shift', kg, to: new Map(planned.map((s) => [s.id, Math.max(0, s.weightKg! + kg)])) };
  }
  const change = left.filter((s) => s.weightKg == null || !close(s.weightKg, now));
  return change.length ? { mode: 'same', kg: now, to: new Map(change.map((s) => [s.id, now])) } : null;
}
