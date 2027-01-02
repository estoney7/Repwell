import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { suggestForSet } from '../lib/bigSuggest';
import { formatClock, formatWeight, fromDisplay, toDisplay } from '../lib/calc';
import { adjustRest, remainingSec, stopRest, subscribe, type TimerState } from '../lib/timer';
import type { LoggedSet, Workout, WorkoutEntry } from '../lib/types';
import { lastEntryFor, nextSetPosition, occurrenceOf, roleOf } from '../lib/workouts';
import { exerciseName, fmtDate, Icon, useExercises, useSettings } from './common';
import { SetStepper } from './stepper';
import { usesBarbell } from '../lib/load';
import { plateLine, useBarAndPlates } from './tools';
import { fmtSec } from '../lib/timed';
import { hasSetsLeft, useSpread } from './spread';

/**
 * Large text view: one set at a time in big type, and a huge rest countdown, for
 * glancing at the phone from a bench or rack. Taps go through the same handlers as
 * the normal list, so rest timers, records and saving all work the same way.
 */
export function BigView({
  w,
  onTick,
  onChangeSet,
  onClose
}: {
  w: Workout;
  /** last: history for the exercise, which also fills the next blank set. */
  onTick: (entry: WorkoutEntry, set: LoggedSet, last: Awaited<ReturnType<typeof lastEntryFor>> | undefined) => void;
  onChangeSet: (entryId: string, setId: string, patch: Partial<LoggedSet>) => void;
  onClose: () => void;
}) {
  const { byId } = useExercises();
  const { unit, weightStep } = useSettings();
  const [timer, setTimer] = useState<TimerState | null>(null);
  const [, tick] = useState(0);
  const [edit, setEdit] = useState(false);
  useEffect(() => subscribe(setTimer), []);
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(id);
  }, []);

  const pos = nextSetPosition(w);
  const entry = pos ? w.entries[pos.entryIndex] : null;
  const set = entry && pos ? entry.sets[pos.setIndex] : null;
  const working = entry ? entry.sets.filter((s) => s.type !== 'warmup') : [];
  const label = set ? (set.type === 'warmup' ? 'Warm up' : `Set ${working.indexOf(set) + 1} of ${working.length}`) : '';
  const left = timer ? remainingSec(timer) : 0;
  const resting = !!timer && left > 0;
  const shown = (kg: number | null) => (toDisplay(kg, unit) != null ? Number(formatWeight(kg, unit)) : null);

  // A blank set gets last time's numbers (or the set just done, or the target reps),
  // shown grey until Done saves them, so most sets take one tap.
  const occurrence = pos ? occurrenceOf(w.entries, pos.entryIndex) : 0;
  const role = entry ? roleOf(entry.sets) : 'work';
  const last = useLiveQuery(
    () => (entry ? lastEntryFor(entry.exerciseId, w.id, w.templateId, occurrence, role) : Promise.resolve(null)),
    [entry?.exerciseId, w.id, w.templateId, occurrence, role]
  );
  const sug = entry && pos ? suggestForSet(entry, pos.setIndex, last?.entry.sets ?? [], last?.other) : null;
  const weightKg = set ? (sug ? sug.weightKg : set.weightKg) : null;
  const reps = set ? (sug ? sug.reps : set.reps) : null;
  const sec = set ? (sug ? sug.sec : set.sec) ?? null : null;
  const amount = sec != null ? fmtSec(sec) : reps ?? '-';
  const sugText = !sug
    ? null
    : sug.from === 'last-time' && last
      ? `From ${last.other ? last.workout.name || 'another workout' : 'last time'}, ${fmtDate(last.workout.startedAt, { month: 'short', day: 'numeric' })}`
      : sug.from === 'earlier-set'
        ? 'Same as your last set'
        : `${entry?.timed ? 'Time' : 'Reps'} from the plan`;
  // "BW" only for bodyweight moves; a blank weight on anything else shows a dash.
  const blankWeight = entry && byId.get(entry.exerciseId)?.equipment === 'body only' ? 'BW' : '-';
  // Set by a number typed or bumped in the panel. iPhone saves a typed number in the same tap
  // that ticks the set off, before this screen has redrawn, so `sug` would still be the old
  // suggestion and would write over what was typed.
  const typed = useRef<string | null>(null);
  const nums = (s: { weightKg: number | null; reps: number | null; sec?: number }) => ({ weightKg: s.weightKg, reps: s.reps, ...(s.sec != null ? { sec: s.sec } : {}) });
  // The new weight can go on the sets left too. A blank set also gets the reps it was about to show.
  const spread = useSpread(w.entries, (e, to) => {
    e.sets.forEach((x, i) => {
      if (!to.has(x.id) || x.done) return;
      const fill = suggestForSet(e, i, e.id === entry?.id ? last?.entry.sets ?? [] : [], last?.other);
      onChangeSet(e.id, x.id, { ...(fill ? nums(fill) : {}), weightKg: to.get(x.id)!, carried: undefined });
    });
  });
  // A double tap must not tick off the set after this one too (3.3.1).
  const tickedAt = useRef(0);
  const done = () => {
    if (!entry || !set || !pos || Date.now() - tickedAt.current < 700) return;
    tickedAt.current = Date.now();
    spread.ticked(set.id);
    if (sug && typed.current !== set.id) onChangeSet(entry.id, set.id, nums(sug));
    onTick(entry, set, last);
  };

  // During rest: what goes on the bar next, and the change from the set just done.
  const kit = useBarAndPlates();
  const ex = entry ? byId.get(entry.exerciseId) : undefined;
  const usesBar = usesBarbell(ex);
  const lastDone = w.entries
    .flatMap((e) => e.sets.filter((x) => x.done && x.completedAt).map((x) => ({ e, x })))
    .sort((a, b) => (b.x.completedAt ?? '').localeCompare(a.x.completedAt ?? ''))[0];
  const nextShown = shown(weightKg);
  const prevShown = lastDone && entry && lastDone.e.exerciseId === entry.exerciseId ? shown(lastDone.x.weightKg) : null;
  const diff = nextShown != null && prevShown != null ? Math.round((nextShown - prevShown) * 100) / 100 : null;
  const fmt = (v: number) => String(Math.round(v * 100) / 100);
  const change =
    diff == null
      ? null
      : diff === 0
        ? 'Same weight'
        : `${diff > 0 ? 'Add' : 'Take off'} ${fmt(Math.abs(diff))} ${unit}${usesBar ? `, ${fmt(Math.abs(diff) / 2)} each side` : ''}`;
  const plates = usesBar && nextShown != null ? plateLine(nextShown, kit.bar, kit.plates) : null;

  return createPortal(
    <div className="big-view" role="dialog" aria-label="Large text view">
      <div className="big-top">
        <button className="btn small" onClick={onClose}>
          <Icon name="close" size={16} /> Close
        </button>
        <span className="muted small clamp">{w.name}</span>
      </div>

      {resting ? (
        <div className="big-rest">
          <div className="big-kicker">Rest</div>
          <div className="big-clock">{formatClock(left)}</div>
          <div className="big-rest-btns">
            <button className="btn big" onClick={() => adjustRest(-15)} aria-label="15 seconds less">−15</button>
            <button className="btn big" onClick={() => adjustRest(15)}>+15</button>
            <button className="btn big" onClick={stopRest}>Skip</button>
          </div>
          {entry && set ? (
            <div className="big-next">
              <div className="big-next-kicker">Up next · {label}</div>
              <div className="big-next-name">{exerciseName(byId, entry.exerciseId)}</div>
              <button className="big-next-nums" onClick={() => setEdit(true)} aria-label="Change next set">
                {weightKg != null ? `${formatWeight(weightKg, unit)} ${unit}` : blankWeight} × {amount}
              </button>
              {!edit && spread.node}
              {change && <div className={`big-change ${diff! > 0 ? 'up' : diff! < 0 ? 'down' : ''}`}>{change}</div>}
              {plates && <div className="small soft">Each side: {plates}</div>}
              {sugText && <div className="small soft">{sugText}</div>}
            </div>
          ) : (
            <div className="big-next">Last set done. Close this view to finish.</div>
          )}
        </div>
      ) : entry && set ? (
        <div className="big-set">
          <div className="big-kicker">{label}</div>
          <div className="big-name">{exerciseName(byId, entry.exerciseId)}</div>
          {entry.target && <div className="target big-target">{entry.target}</div>}
          <button className={`big-numbers ${set.carried || sug ? 'carried' : ''}`} onClick={() => setEdit(true)} aria-label="Change weight and reps">
            <span className="big-w">{weightKg != null ? formatWeight(weightKg, unit) : blankWeight}</span>
            <span className="big-u">{weightKg != null ? unit : ''}</span>
            <span className="big-x">×</span>
            <span className={`big-r ${sec != null ? 'time' : ''}`}>{amount}</span>
          </button>
          {!edit && spread.node}
          {sugText && <div className="small big-from">{sugText}</div>}
          <div className="muted small big-hint">Tap the numbers to change them</div>
          <button className="btn primary block big big-done" onClick={done}>
            <Icon name="check" size={26} /> Done
          </button>
        </div>
      ) : (
        <div className="big-set">
          <div className="big-name">All sets done</div>
          <p className="muted">Close this view to finish the workout.</p>
        </div>
      )}

      {edit && entry && set && (
        <SetStepper
          title={`${exerciseName(byId, entry.exerciseId)} · ${label}`}
          unit={unit}
          weight={shown(weightKg)}
          reps={reps}
          weightStep={weightStep}
          done={set.done}
          onWeight={(v) => {
            const first = sug && typed.current !== set.id;
            spread.changing(set, weightKg);
            typed.current = set.id;
            onChangeSet(entry.id, set.id, { ...(first ? nums(sug) : {}), weightKg: fromDisplay(v, unit), carried: undefined });
          }}
          onReps={(v) => {
            const first = sug && typed.current !== set.id;
            typed.current = set.id;
            onChangeSet(entry.id, set.id, { reps: v == null ? null : Math.round(v), ...(first ? { weightKg: sug.weightKg } : {}), carried: undefined });
          }}
          timed={
            entry.timed
              ? {
                  sec,
                  onSec: (v) => {
                    const first = sug && typed.current !== set.id;
                    typed.current = set.id;
                    onChangeSet(entry.id, set.id, { ...(first ? { weightKg: sug.weightKg } : {}), reps: null, sec: v, carried: undefined });
                  }
                }
              : undefined
          }
          offer={spread.setId === set.id && spread.node}
          offerHint={hasSetsLeft(entry.sets, set.id) ? 'Change the weight to use it on the sets left too.' : undefined}
          onTick={done}
          onClose={() => setEdit(false)}
        />
      )}
    </div>,
    document.body
  );
}
