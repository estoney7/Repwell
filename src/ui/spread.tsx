import { useEffect, useState } from 'react';
import { formatWeight } from '../lib/calc';
import { spreadOffer } from '../lib/spread';
import type { LoggedSet, WorkoutEntry } from '../lib/types';
import { Icon, useSettings } from './common';

/**
 * "Use 140 lb on the 2 sets left", offered after the weight of one set is changed. The offer
 * stays until it is used, waved away, or the next set is ticked off.
 */
export function useSpread(entries: WorkoutEntry[], setWeights: (entry: WorkoutEntry, to: Map<string, number | null>) => void) {
  const { unit } = useSettings();
  const [from, setFrom] = useState<{ id: string; kg: number | null } | null>(null);
  // What was just done, with its undo. Shown in place of the offer, because the undo bar at
  // the bottom of the screen is covered while the weight panel is open.
  const [used, setUsed] = useState<{ id: string; text: string; undo: () => void } | null>(null);
  useEffect(() => {
    if (!used) return;
    const t = setTimeout(() => setUsed(null), 8000);
    return () => clearTimeout(t);
  }, [used]);
  const entry = from ? entries.find((e) => e.sets.some((s) => s.id === from.id)) : undefined;
  const offer = from && entry ? spreadOffer(entry.sets, from.id, from.kg) : null;
  let node = null;
  if (offer && entry && from) {
    const n = offer.to.size;
    const w = `${formatWeight(Math.abs(offer.kg), unit)} ${unit}`;
    const which = n === 1 ? 'the 1 set left' : `the ${n} sets left`;
    const text = offer.mode === 'same' ? `Use ${w} on ${which}` : offer.kg > 0 ? `Add ${w} to ${which}` : `Take ${w} off ${which}`;
    const apply = () => {
      const before = new Map(entry.sets.filter((s) => offer.to.has(s.id)).map((s) => [s.id, s.weightKg]));
      setWeights(entry, offer.to);
      setFrom(null);
      setUsed({
        id: from.id,
        text: offer.mode === 'same' ? `${w} is on ${n === 1 ? '1 more set' : `${n} more sets`}` : `${w} ${offer.kg > 0 ? 'added to' : 'taken off'} ${n === 1 ? '1 set' : `${n} sets`}`,
        undo: () => setWeights(entry, before)
      });
    };
    node = (
      <div className="spread">
        <button className="spread-main" onClick={apply}>
          <Icon name="down" size={16} /> {text}
        </button>
        <button className="icon-btn" aria-label="No thanks" onClick={() => setFrom(null)}>
          <Icon name="close" size={16} />
        </button>
      </div>
    );
  }
  if (!node && used)
    node = (
      <div className="spread used" role="status">
        <span className="spread-main"><Icon name="check" size={16} /> {used.text}</span>
        <button className="link" onClick={() => { used.undo(); setUsed(null); }}>Undo</button>
      </div>
    );
  return {
    node,
    /** The set whose change is on offer, while there is an offer. */
    setId: offer ? from!.id : used?.id ?? null,
    /** Call when the weight of a set is about to change, with the weight it shows now. */
    changing: (set: LoggedSet, shownKg = set.weightKg) => {
      setUsed(null);
      setFrom((f) => (f?.id === set.id ? f : { id: set.id, kg: shownKg }));
    },
    /** Call when a set is ticked off: an offer from an earlier set is out of date. */
    ticked: (id: string) => {
      setFrom((f) => (f && f.id !== id ? null : f));
      setUsed(null);
    }
  };
}

/** Whether a change to this set could be carried on: there are later sets of its kind to do. */
export const hasSetsLeft = (sets: LoggedSet[], id: string) => {
  const i = sets.findIndex((s) => s.id === id);
  const kind = (s: LoggedSet) => (s.type === 'warmup' || s.type === 'drop' ? s.type : 'work');
  return i >= 0 && sets.slice(i + 1).some((s) => !s.done && kind(s) === kind(sets[i]));
};
