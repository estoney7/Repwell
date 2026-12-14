import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatClock, formatWeight, fromDisplay, toDisplay } from '../lib/calc';
import { adjustRest, remainingSec, stopRest, subscribe, type TimerState } from '../lib/timer';
import type { LoggedSet, Workout, WorkoutEntry } from '../lib/types';
import { nextSetPosition } from '../lib/workouts';
import { exerciseName, Icon, useExercises, useSettings } from './common';
import { SetStepper } from './stepper';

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
  onTick: (entry: WorkoutEntry, set: LoggedSet) => void;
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
            <button className="btn big" onClick={() => adjustRest(-15)}>-15</button>
            <button className="btn big" onClick={() => adjustRest(15)}>+15</button>
            <button className="btn big" onClick={stopRest}>Skip</button>
          </div>
          {entry && set && (
            <div className="big-next">
              Next: {exerciseName(byId, entry.exerciseId)}, {label.toLowerCase()}
              {set.weightKg != null ? `, ${formatWeight(set.weightKg, unit)} ${unit}` : ''}
              {set.reps != null ? ` x ${set.reps}` : ''}
            </div>
          )}
        </div>
      ) : entry && set ? (
        <div className="big-set">
          <div className="big-kicker">{label}</div>
          <div className="big-name">{exerciseName(byId, entry.exerciseId)}</div>
          {entry.target && <div className="target big-target">{entry.target}</div>}
          <button className={`big-numbers ${set.carried ? 'carried' : ''}`} onClick={() => setEdit(true)} aria-label="Change weight and reps">
            <span className="big-w">{set.weightKg != null ? formatWeight(set.weightKg, unit) : 'BW'}</span>
            <span className="big-u">{set.weightKg != null ? unit : ''}</span>
            <span className="big-x">x</span>
            <span className="big-r">{set.reps ?? '-'}</span>
          </button>
          <div className="muted small big-hint">Tap the numbers to change them</div>
          <button className="btn primary block big big-done" onClick={() => onTick(entry, set)}>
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
          weight={shown(set.weightKg)}
          reps={set.reps}
          weightStep={weightStep}
          done={set.done}
          onWeight={(v) => onChangeSet(entry.id, set.id, { weightKg: fromDisplay(v, unit), carried: undefined })}
          onReps={(v) => onChangeSet(entry.id, set.id, { reps: v == null ? null : Math.round(v), carried: undefined })}
          onTick={() => onTick(entry, set)}
          onClose={() => setEdit(false)}
        />
      )}
    </div>,
    document.body
  );
}
