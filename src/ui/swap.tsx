import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { finishedWorkouts } from '../lib/workouts';
import { equipmentChips, musclesOf, suggestSubstitutes } from '../lib/substitutes';
import type { Exercise } from '../lib/types';
import { formatWeight } from '../lib/calc';
import { Icon, Sheet, titleCase, useExercises, useSettings } from './common';
import { Thumb } from './exercises';
import { searchExercises } from './exercisePicker';
import { useActiveGym } from './gyms';

/** How often each exercise was done, and its best recent set, from finished workouts. */
function useDoneStats() {
  return (
    useLiveQuery(async () => {
      const count = new Map<string, number>();
      const last = new Map<string, { kg: number | null; reps: number | null }>();
      for (const w of await finishedWorkouts()) {
        for (const e of w.entries) {
          if (!e.sets.some((s) => s.done)) continue;
          count.set(e.exerciseId, (count.get(e.exerciseId) ?? 0) + 1);
          if (!last.has(e.exerciseId)) {
            const top = e.sets.filter((s) => s.done && s.type !== 'warmup').sort((a, b) => (b.weightKg ?? 0) - (a.weightKg ?? 0))[0];
            if (top) last.set(e.exerciseId, { kg: top.weightKg, reps: top.reps });
          }
        }
      }
      return { count, last };
    }, []) ?? { count: new Map<string, number>(), last: new Map<string, { kg: number | null; reps: number | null }>() }
  );
}

/**
 * "Machine busy?" sheet: alternatives for the same muscles, best first, with a filter by
 * equipment and a way out to the full exercise search.
 */
export function SwapSheet({
  exerciseId,
  exclude = [],
  note,
  notes,
  onPick,
  onSearch,
  onClose
}: {
  exerciseId: string;
  exclude?: string[];
  note?: string;
  /** The exercise's own notes; a program line such as "Swap options: A, B" is shown first. */
  notes?: string;
  onPick: (id: string) => void;
  onSearch: () => void;
  onClose: () => void;
}) {
  const { all, byId } = useExercises();
  const { unit } = useSettings();
  const gym = useActiveGym();
  const stats = useDoneStats();
  const [gear, setGear] = useState('');
  const target = byId.get(exerciseId);
  const list = useMemo(
    () =>
      target
        ? suggestSubstitutes(target, all, byId, {
            doneCount: stats.count,
            gymEquipment: gym?.equipment,
            exclude: new Set(exclude),
            limit: 60
          })
        : [],
    [target, all, byId, stats, gym, exclude.join()]
  );
  const chips = equipmentChips(list, byId);
  const shown = list.filter((s) => !gear || musclesOf(s.exercise, byId).equipment === gear).slice(0, 10);
  const own = target ? musclesOf(target, byId) : null;
  // Swap options written in the program, matched to exercises where the name is clear.
  const programOpts = useMemo(() => {
    const m = /swap options?\s*:\s*([^.\n]+)/i.exec(notes ?? '');
    if (!m) return [];
    return m[1].split(/,|\bor\b/).map((x) => x.trim()).filter(Boolean).map((name) => ({ name, ex: searchExercises(all, name, '')[0] }));
  }, [notes, all]);
  return (
    <Sheet title={target ? `Swap ${target.name}` : 'Swap exercise'} onClose={onClose}>
      <p className="muted small swap-intro">
        Machine busy? These work the same muscles{own?.primary[0] ? ` (${own.primary.join(', ')})` : ''}. Exercises you have done before come first.
      </p>
      {programOpts.length > 0 && (
        <div className="swap-program">
          <div className="swap-program-head small">From your program</div>
          {programOpts.map((o) =>
            o.ex ? (
              <button key={o.name} className="chip" onClick={() => onPick(o.ex!.id)}>{o.ex.name}</button>
            ) : (
              <span key={o.name} className="chip off" title="Not in the exercise list">{o.name}</span>
            )
          )}
        </div>
      )}
      {chips.length > 1 && (
        <div className="chips">
          <button className={`chip ${!gear ? 'on' : ''}`} onClick={() => setGear('')}>Any</button>
          {chips.map((c) => (
            <button key={c} className={`chip ${gear === c ? 'on' : ''}`} onClick={() => setGear(gear === c ? '' : c)}>
              {titleCase(c)}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="muted">No close match in the library{gear ? ` with ${gear}` : ''}. Search for any exercise below.</p>
      ) : (
        <ul className="list swap-list">
          {shown.map((s, i) => {
            const e = s.exercise;
            const base = e.baseId ? byId.get(e.baseId) : undefined;
            const last = stats.last.get(e.id);
            return (
              <li key={e.id} style={{ ['--i' as string]: i }}>
                <button className="row" onClick={() => onPick(e.id)}>
                  <Thumb e={(e.images.length ? e : base) ?? e} />
                  <div className="grow">
                    <div className="swap-name">{e.name}</div>
                    <div className="muted small">
                      {titleCase(musclesOf(e, byId).equipment)} · {s.reasons.join(' · ')}
                    </div>
                    {last && (
                      <div className="swap-last small">
                        Last time {last.kg != null ? `${formatWeight(last.kg, unit)} ${unit}` : 'BW'} x {last.reps ?? 0}
                      </div>
                    )}
                  </div>
                  <span className="swap-go" aria-hidden="true">
                    <Icon name="refresh" size={18} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {note && <p className="muted small">{note}</p>}
      <button className="btn block" onClick={onSearch}>
        <Icon name="search" size={18} /> Search all exercises
      </button>
    </Sheet>
  );
}
