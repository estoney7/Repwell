import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { finishedWorkouts } from '../lib/workouts';
import { equipmentChips, musclesOf, suggestSubstitutes } from '../lib/substitutes';
import type { Exercise } from '../lib/types';
import { formatWeight } from '../lib/calc';
import { Icon, Sheet, titleCase, useExercises, useSettings } from './common';
import { Thumb } from './exercises';
import { db } from '../lib/db';
import { newId, nowIso } from '../lib/ids';
import { gearFromName, matchSwapOption, PATTERN_LABEL, patternOf, programSwapNames } from '../lib/movement';
import { useActiveGym } from './gyms';

/** "cable, dumbbell or machine" */
const listWords = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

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
  /** The name comes along for an exercise added just now, before the list has it. */
  onPick: (id: string, name?: string) => void;
  onSearch: () => void;
  onClose: () => void;
}) {
  const { all, byId } = useExercises();
  const { unit } = useSettings();
  const gym = useActiveGym();
  const stats = useDoneStats();
  const [gear, setGear] = useState('');
  const target = byId.get(exerciseId);
  // Swap options written in the program ("Swap options: A, B, C"), matched to your exercises
  // or the library by name and movement. Shown first; ones with no match can be added.
  const programOpts = useMemo(() => {
    if (!target) return [];
    const seen = new Set<string>();
    return programSwapNames(notes)
      .map((raw) => matchSwapOption(raw, target, all, stats.count))
      .filter((o) => !o.same && !(o.exercise && (seen.has(o.exercise.id) || !seen.add(o.exercise.id))));
  }, [notes, all, target, stats]);
  const programIds = new Set(programOpts.map((o) => o.exercise?.id).filter(Boolean) as string[]);
  const programGear = programOpts.filter((o) => o.gear).map((o) => o.gear!);
  const list = useMemo(
    () =>
      target
        ? suggestSubstitutes(target, all, byId, {
            doneCount: stats.count,
            gymEquipment: gym?.equipment,
            exclude: new Set([...exclude, ...programIds]),
            limit: 60
          })
        : [],
    [target, all, byId, stats, gym, exclude.join(), [...programIds].join()]
  );
  const chips = equipmentChips(list, byId);
  const shown = list.filter((s) => !gear || musclesOf(s.exercise, byId).equipment === gear).slice(0, 10);
  const own = target ? musclesOf(target, byId) : null;
  const pattern = target ? patternOf(target.name) ?? (target.baseId ? patternOf(byId.get(target.baseId)?.name ?? '') : null) : null;
  const programRows = programOpts.filter((o) => !o.gear);

  // A program option with no match becomes your own exercise, with the muscles of the one it stands in for.
  const addAndPick = async (name: string) => {
    if (!target || !own) return;
    const ex: Exercise = {
      id: newId(),
      name: name.replace(/\s+/g, ' ').trim(),
      category: 'strength',
      equipment: gearFromName(name, own.equipment),
      primaryMuscles: own.primary,
      secondaryMuscles: own.secondary,
      instructions: [],
      images: [],
      source: 'custom',
      notes: `Added from the swap options for ${target.name}.`,
      createdAt: nowIso(),
      updatedAt: nowIso()
    };
    await db.customExercises.put(ex);
    onPick(ex.id, ex.name);
  };

  const row = (e: Exercise, reasons: string[], i: number, key = e.id) => {
    const base = e.baseId ? byId.get(e.baseId) : undefined;
    const last = stats.last.get(e.id);
    return (
      <li key={key} style={{ ['--i' as string]: i }}>
        <button className="row" onClick={() => onPick(e.id)}>
          <Thumb e={(e.images.length ? e : base) ?? e} />
          <div className="grow">
            <div className="swap-name">{e.name}</div>
            <div className="muted small">
              {titleCase(musclesOf(e, byId).equipment)} · {reasons.join(' · ')}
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
  };

  return (
    <Sheet title={target ? `Swap ${target.name}` : 'Swap exercise'} onClose={onClose}>
      <p className="muted small swap-intro">
        Machine busy?{' '}
        {pattern
          ? `These move the same way (${PATTERN_LABEL[pattern]}).`
          : `These work the same muscles${own?.primary[0] ? ` (${own.primary.join(', ')})` : ''}.`}{' '}
        Exercises you have done before rank higher.
      </p>
      {(programRows.length > 0 || programGear.length > 0) && (
        <div className="swap-program">
          <div className="swap-program-head small">From your program</div>
          {programRows.length > 0 && (
            <ul className="list swap-list">
              {programRows.map((o, i) => {
                const done = o.exercise ? stats.count.get(o.exercise.id) ?? 0 : 0;
                return o.exercise ? (
                  row(o.exercise, ['In your program', ...(done ? [`Done ${done === 1 ? 'once' : `${done} times`}`] : [])], i, `p:${o.name}`)
                ) : (
                  <li key={`p:${o.name}`} style={{ ['--i' as string]: i }}>
                    <button className="row" onClick={() => void addAndPick(o.name)}>
                      <span className="thumb swap-new-thumb" aria-hidden="true">
                        <Icon name="plus" size={20} />
                      </span>
                      <div className="grow">
                        <div className="swap-name">{o.name}</div>
                        <div className="muted small">Not in your exercises yet. Tap to add it and swap.</div>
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
          {programGear.length > 0 && (
            <p className="swap-program-gear small">
              {programRows.length ? 'Or any' : 'Any'} {listWords(programGear.map((g) => titleCase(g).toLowerCase()))} version works. Use the filter below to see them.
            </p>
          )}
        </div>
      )}
      {programRows.length > 0 && <div className="swap-more-head small">More options</div>}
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
        <ul className="list swap-list">{shown.map((s, i) => row(s.exercise, s.reasons, i + programRows.length))}</ul>
      )}
      {note && <p className="muted small">{note}</p>}
      <button className="btn block" onClick={onSearch}>
        <Icon name="search" size={18} /> Search all exercises
      </button>
    </Sheet>
  );
}
