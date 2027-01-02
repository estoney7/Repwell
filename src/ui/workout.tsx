import { finishedWorkouts } from '../lib/workouts';
import { estimateRemaining, fmtClock } from '../lib/duration';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { keepInPlace, useFlip } from './motion';
import { SwapSheet } from './swap';
import { FinishCelebration } from './celebrate';
import { shareCard } from './shareCard';
import { accentOf } from '../lib/theme';
import { useLiveQuery } from 'dexie-react-hooks';
import { easeSets, loadable, progressionHint, rangeFor, REP_CHOICES, topOfRange, warmupPlan } from '../lib/progression';
import { usesBarbell } from '../lib/load';
import { SaveQueue } from '../lib/saveQueue';
import { findPastWarmups, roundToStep, scaleWarmups } from '../lib/warmups';
import { db, getSettings } from '../lib/db';
import { nowIso } from '../lib/ids';
import { formatClock, formatDuration, formatTotal, formatWeight, fromDisplay, muscleSets, prsInWorkout, toDisplay, workoutSetCount, workoutVolumeKg, type PRKind } from '../lib/calc';
import { startRest, stopRest, unlockAudio } from '../lib/timer';
import type { LoggedSet, Template, Workout, WorkoutEntry } from '../lib/types';
import {
  activeWorkout,
  blankSet,
  blocksOf,
  discardWorkout,
  dropRescueCopy,
  keepRescueCopy,
  finishedBlocks,
  finishWorkout,
  lastEntryFor,
  makeEntry,
  nextInProgram,
  nextSetPosition,
  occurrenceOf,
  restAfterSet,
  roleOf,
  saveWorkout,
  startWorkout,
  templateFromWorkout,
  moveAfterTick,
  supersetTags,
  toggleSupersetWithNext,
  diffFromTemplate,
  updateTemplateFromWorkout,
  swapEntry,
  setTemplateRepRange,
  setTemplateTimed,
  withFullWeights,
  type Block
} from '../lib/workouts';
import { CountUp, entryName, exerciseName, fmtDate, fmtTime, Icon, NumberBox, plural, Sheet, titleCase, useExercises, useLoadFactor, useNow, useSettings } from './common';
import { keepRowAbovePanel, SetStepper, SwipeRow } from './stepper';
import { haptic } from '../lib/haptic';
import { ReorderSheet } from './reorder';
import { plateLine, ToolsSheet, useBarAndPlates } from './tools';
import { epley1RM } from '../lib/calc';
import { bestSet, compareWithLast, compareWorkout } from '../lib/summary';
import { fmtSec, setText, setTimed } from '../lib/timed';
import { FORGOTTEN_MS, idleMs, lastTickAt, LEFT_OPEN_MS } from '../lib/times';
import { hasSetsLeft, useSpread } from './spread';
import { fillAfterTick, followToday, suggestForSet } from '../lib/bigSuggest';
import { TimesEditor } from './times';
import { nextType, RirSelect, TYPE_LABEL } from './rir';
import { dismissUndo, offerUndo } from '../lib/undo';
import { ExercisePicker } from './exercisePicker';
import { BigView } from './bigView';
import { BodyMap } from './bodyMap';
import { jumpTo, onNextSet, whenStill } from './jump';
import { recordHint } from '../lib/recordHint';
import { noteWithoutSwaps, programSwapNames } from '../lib/movement';
import { ExerciseDetail } from './exercises';
import { HomeScreen, splitTitle } from './home';
import { BackupReminder } from './unlock';
import { BagStrip } from './bag';
import { cloudBackup } from '../lib/cloud';
import { canHandOver, SendToHealthButton, shortcutUrl } from './health';

/** What lastEntryFor found; undefined while it is still being read. */
type LastEntry = Awaited<ReturnType<typeof lastEntryFor>> | undefined;

const PR_LABEL: Record<PRKind, string> = { weight: 'Weight PR', '1rm': '1RM PR', volume: 'Volume PR', reps: 'Rep PR', time: 'Time PR' };

function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: any = null;
    let cancelled = false;
    const get = async () => {
      try {
        lock = await (navigator as any).wakeLock.request('screen');
      } catch {
        /* denied or unsupported */
      }
    };
    void get();
    const vis = () => document.visibilityState === 'visible' && !cancelled && get();
    document.addEventListener('visibilitychange', vis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', vis);
      lock?.release?.().catch(() => {});
    };
  }, [on]);
}

export function WorkoutScreen() {
  const [w, setW] = useState<Workout | null | undefined>(undefined);
  const [summary, setSummary] = useState<Workout | null>(null);
  // The workout as it was just before finishing, with unticked exercises still in it.
  const [planned, setPlanned] = useState<Workout | null>(null);
  useEffect(() => {
    // Right after coming back from the background the first read can fail; try again.
    let gone = false;
    const load = (left: number): Promise<void> =>
      activeWorkout().then(
        (x) => void (gone || setW(x ?? null)),
        (e) => {
          if (gone) return;
          if (!left) throw e;
          setTimeout(() => void load(left - 1), 500);
        }
      );
    void load(6);
    return () => void (gone = true);
  }, []);
  // Each change of view (start, workout, summary) begins at the top of the page.
  const view = summary ? 'summary' : w ? `w-${w.id}` : String(w);
  useEffect(() => {
    scrollTo(0, 0);
  }, [view]);
  if (w === undefined)
    return (
      <section className="app-loading">
        <header className="screen-head">
          <h1>Workout</h1>
        </header>
      </section>
    );
  if (summary) return <Summary w={summary} planned={planned ?? summary} onDone={() => { setSummary(null); setPlanned(null); }} />;
  if (!w) return <HomeScreen onStart={setW} />;
  return (
    <ActiveWorkout
      initial={w}
      onEnd={(finished, planned) => {
        setW(null);
        if (finished) setSummary(finished);
        setPlanned(planned ?? null);
      }}
    />
  );
}

function ActiveWorkout({ initial, onEnd }: { initial: Workout; onEnd: (finished: Workout | null, planned?: Workout) => void }) {
  const settings = useSettings();
  const { byId } = useExercises();
  const [w, setW] = useState(initial);
  const [picker, setPicker] = useState<null | { replace?: string }>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const now = useNow(15000);
  useWakeLock(settings.keepAwake);

  const loaded = useLiveQuery(() => finishedWorkouts(), []);
  const history = loaded ?? [];
  // Left open: nothing ticked off for 2 hours or more. The finish estimate means nothing then.
  const idle = idleMs(w, now);
  const leftOpen = idle >= LEFT_OPEN_MS;
  const remaining = leftOpen ? null : estimateRemaining(w, history, now);
  const prs = useMemo(() => prsInWorkout(w, history), [w, history]);

  // Every change is written straight to the device, so nothing is lost if Safari reloads.
  // A save the phone refuses is tried again, and the newest version is kept aside until it works.
  const [saveTrouble, setSaveTrouble] = useState(false);
  const [queue] = useState(
    () =>
      new SaveQueue<Workout>(saveWorkout, (failed, latest) => {
        if (failed) keepRescueCopy(latest);
        else dropRescueCopy();
        setSaveTrouble(failed);
      })
  );
  useEffect(() => {
    queue.start();
    return () => queue.stop();
  }, [queue]);
  const update = (fn: (draft: Workout) => void) => {
    setW((prev) => {
      const draft = structuredClone(prev);
      fn(draft);
      queue.push(draft);
      return draft;
    });
  };

  const addExercises = async (ids: string[]) => {
    if (picker?.replace) await swapTo(picker.replace, ids[0]);
    else {
      const entries = await Promise.all(ids.map((id) => makeEntry(id)));
      update((d) => d.entries.push(...entries));
    }
    setPicker(null);
  };

  // Machine busy: the sets still to do move to the new exercise; ticked sets stay put.
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const swapTo = async (entryId: string, exerciseId: string | undefined, name?: string) => {
    const old = w.entries.find((e) => e.id === entryId);
    if (!old || !exerciseId) return;
    const next = await swapEntry(old, exerciseId);
    const before = structuredClone(old);
    update((d) => {
      const i = d.entries.findIndex((e) => e.id === entryId);
      if (i >= 0) d.entries.splice(i, 1, ...next);
    });
    offerUndo(`Swapped to ${name ?? exerciseName(byId, exerciseId)}`, () =>
      update((d) => {
        const i = d.entries.findIndex((e) => e.id === next[0].id);
        if (i >= 0) d.entries.splice(i, next.length, before);
      })
    );
  };
  const listRef = useRef<HTMLDivElement>(null);
  useFlip(listRef, w.entries.map((e) => e.id).join());

  // When a tick makes it another exercise's turn, in a superset (3.4) or after a finished
  // exercise (3.6), the page moves there and the panel for that set opens. It waits for the check
  // animation and for a finished card to fold, so a double tap can't land on another row.
  const current = useRef(w);
  current.current = w;
  const following = useRef(0);
  const cancelOpen = useRef(() => {});
  const [openSet, setOpenSet] = useState<{ id: string; at: number } | null>(null);
  const shrinkNow = useRef(() => {});
  useEffect(() => () => { clearTimeout(following.current); cancelOpen.current(); }, []);
  const moveOn = (entryId: string) => {
    clearTimeout(following.current);
    cancelOpen.current();
    // An iPhone leaves the last used picker focused, so let go of it to see if one opens after the tick.
    if (document.activeElement instanceof HTMLSelectElement) document.activeElement.blur();
    following.current = window.setTimeout(() => {
      // Busy with something else by now: a panel is open, or reps in reserve are being picked.
      if (busy() || document.querySelector('.big-view')) return;
      const to = moveAfterTick(current.current, entryId);
      if (!to) return;
      // Exercises left behind shrink first, so nothing changes size under the move.
      shrinkNow.current();
      // To the top of the card, also where the panel then covers a later set: the panel names it.
      jumpTo(to.entryId, to.setId);
      cancelOpen.current = whenStill(() => !busy() && setOpenSet({ id: to.setId, at: Date.now() }));
    }, FOLLOW_MS);
  };

  const completeSet = (entry: WorkoutEntry, set: LoggedSet, last: LastEntry) => {
    unlockAudio();
    const willBeDone = !set.done;
    update((d) => {
      const e = d.entries.find((x) => x.id === entry.id)!;
      const s = e.sets.find((x) => x.id === set.id)!;
      s.done = willBeDone;
      const changed = !s.carried;
      s.carried = undefined;
      s.completedAt = willBeDone ? nowIso() : null;
      // Numbers borrowed from another day make way for the ones typed today.
      if (willBeDone && last?.other && changed) followToday(e, s.id);
      // A next set that is still blank takes its numbers from last time.
      const fill = willBeDone ? fillAfterTick(e, s.id, last) : null;
      if (fill) {
        const next = e.sets.find((x) => x.id === fill.id)!;
        Object.assign(next, fill);
        // A lighter workout (deload, after a break) lowers last time's weights here too.
        if (fill.carried && d.eased) next.weightKg = easeSets([next], fromDisplay(settings.weightStep, settings.unit) ?? 0, false)[0].weightKg;
      }
    });
    if (willBeDone) {
      const rest = restAfterSet(w, entry.id, set.id);
      if (rest > 0) startRest(rest, exerciseName(byId, entry.exerciseId));
      moveOn(entry.id);
    }
  };

  const tags = supersetTags(w.entries);
  const groupSize = (id: string | null) => w.entries.filter((x) => x.supersetId === id).length;
  const groups = w.entries.map((e, i) => ({
    tag: tags[i],
    size: groupSize(e.supersetId),
    inGroup: !!e.supersetId,
    first: !!e.supersetId && w.entries[i - 1]?.supersetId !== e.supersetId,
    last: !!e.supersetId && w.entries[i + 1]?.supersetId !== e.supersetId,
    linkedNext: !!e.supersetId && w.entries[i + 1]?.supersetId === e.supersetId
  }));

  // Finished earlier than the last finished one: shrunk to one line (3.5), unless tapped open.
  // Finishing another exercise shrinks the ones opened by hand again.
  const blocks = blocksOf(w.entries);
  const ended = finishedBlocks(w.entries);
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [shrunk, setShrunk] = useState<string[]>(() => ended.slice(0, -1));
  // Once shrunk it stays so while finished, also when a set of a later exercise is unticked.
  const left = settings.collapseDone === false ? [] : ended.filter((id, i) => i < ended.length - 1 || shrunk.includes(id) || openIds.includes(id));
  const shrink = left.filter((id) => !openIds.includes(id));
  const shrinkKey = shrink.join();
  const endedBefore = useRef(ended.length);
  useEffect(() => {
    if (ended.length > endedBefore.current) setOpenIds([]);
    endedBefore.current = ended.length;
  }, [ended.length]);
  useEffect(() => {
    if (shrinkKey === shrunk.join()) return;
    // After the check animation and the fold, so a double tap can't land on another row, and
    // not behind an open panel.
    const go = () => {
      if (busy()) timer = window.setTimeout(go, SHRINK_MS);
      else keepInPlace(listRef.current, () => setShrunk(shrinkKey ? shrinkKey.split(',') : []));
    };
    let timer = window.setTimeout(go, SHRINK_MS);
    return () => clearTimeout(timer);
  }, [shrinkKey, shrunk]);
  shrinkNow.current = () => {
    if (shrinkKey !== shrunk.join()) keepInPlace(listRef.current, () => setShrunk(shrinkKey ? shrinkKey.split(',') : []), { glide: false });
  };
  const isShrunk = (id: string) => shrunk.includes(id) && shrink.includes(id);
  const openBlock = (id: string, glide = true) => keepInPlace(listRef.current, () => setOpenIds([...openIds, id]), { hold: id, glide });
  const closeBlock = (id: string) =>
    keepInPlace(listRef.current, () => {
      setOpenIds(openIds.filter((x) => x !== id));
      setShrunk([...shrunk.filter((x) => x !== id), id]);
    }, { hold: id });
  const goTo = (entryId: string) => {
    const block = blocks.find((b) => b.entries.some((e) => e.id === entryId));
    if (block && isShrunk(block.id)) openBlock(block.id, false);
    jumpTo(entryId);
  };

  const pos = nextSetPosition(w);
  const nextEntry = pos ? w.entries[pos.entryIndex] : null;
  const nextSetId = pos ? nextEntry!.sets[pos.setIndex].id : null;
  const toNext = useRef(() => {});
  toNext.current = () => nextEntry && nextSetId && jumpTo(nextEntry.id, nextSetId);
  useEffect(() => onNextSet(() => toNext.current()), []);
  const work = w.entries.flatMap((e) => e.sets.filter((x) => x.type !== 'warmup'));
  // "Day 3: Back" reads as a small "Day 3" above "Back".
  const [, day, title] = /^(day\s*\d+)\s*[:.-]\s*(.+)$/i.exec(w.name) ?? [null, '', w.name];

  const [reorder, setReorder] = useState(false);
  const [tools, setTools] = useState(false);
  const [big, setBig] = useState(false);
  const menuEntry = w.entries.find((e) => e.id === menu);
  const menuIndex = w.entries.findIndex((e) => e.id === menu);

  return (
    <section>
      <header className="screen-head active-head">
        {editingName ? (
          <input
            className="title-input"
            autoFocus
            defaultValue={w.name}
            onBlur={(e) => {
              const v = e.target.value.trim() || w.name;
              update((d) => void (d.name = v));
              setEditingName(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        ) : (
          <div className="grow active-title" onClick={() => setEditingName(true)}>
                        <h1>{splitTitle(title).main}</h1>
            <div className="muted small">{[day, splitTitle(title).tag].filter(Boolean).join(' · ') || `Started ${fmtTime(w.startedAt)}`}</div>
          </div>
        )}
        <div className="head-actions">
          <button className="btn small" aria-label="Large text view" onClick={() => setBig(true)}>
            Aa
          </button>
          <button className="btn small" aria-label="Plate and one rep max calculators" onClick={() => setTools(true)}>
            <Icon name="calc" size={18} />
          </button>
          <button className="btn small primary" onClick={() => setEnding(true)}>
            Finish
          </button>
        </div>
      </header>
      <div className="wo-bar">
        <div className="wo-stats small">
          <span><strong>{work.filter((x) => x.done).length}</strong> <span className="muted">of {plural(work.length, 'set')}</span></span>
          <span className="muted">{formatDuration(now - new Date(w.startedAt).getTime())}</span>
          {remaining != null && <span className="finish-at">done about {fmtClock(now + remaining)}</span>}
        </div>
        {w.entries.length > 0 && (
          <div className={`rail ${w.entries.length > 12 ? 'tight' : ''}`} role="group" aria-label="Go to an exercise">
            {w.entries.map((e, i) => {
              const done = e.sets.filter((x) => x.done).length;
              const all = e.sets.length > 0 && done === e.sets.length;
              return (
                <button
                  key={e.id}
                  className={`rail-stop ${all ? 'all' : ''} ${nextEntry?.id === e.id ? 'now' : ''} ${groups[i].inGroup ? 'ss' : ''} ${groups[i].linkedNext ? 'joined' : ''}`}
                  style={{ ['--p' as string]: `${e.sets.length ? (done / e.sets.length) * 100 : 0}%` }}
                  aria-label={`Exercise ${i + 1}, ${entryName(byId, e)}, ${done} of ${plural(e.sets.length, 'set')} done`}
                  onClick={() => goTo(e.id)}
                >
                  {all ? <Icon name="check" size={13} /> : i + 1}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {saveTrouble && (
        <div className="save-trouble small" role="alert">
          <span className="grow">The phone is not saving right now. Your sets are kept and Repwell keeps trying. If this stays, close the app fully and open it again.</span>
          <button className="btn small" onClick={() => void queue.flush().catch(() => {})}>Try now</button>
        </div>
      )}
      {leftOpen && (
        <div className="save-trouble small">
          <span className="grow">
            This workout is still open. {lastTickAt(w) ? `Your last set was ${when(lastTickAt(w)!, now)}.` : `It started ${when(w.startedAt, now)} and no set is ticked off.`}
          </span>
          <button className="btn small" onClick={() => setEnding(true)}>{lastTickAt(w) ? 'End it there' : 'Finish'}</button>
        </div>
      )}
      <BagStrip w={w} />
      {w.eased && (
        <p className="carried-hint small">
          {w.eased === 'deload' ? 'Deload week: weights are 10% under last time and one set is dropped where there were 3 or more. Next time goes back to your full weights.' : 'Easing back in after a break: weights are 10% under last time. Next time goes back to your full weights.'}
          {w.eased === 'comeback' && w.entries.some((e) => e.sets.some((x) => x.carried && !x.done)) && (
            <> <button className="link-btn" onClick={async () => { const full = await withFullWeights(w); update((d) => void Object.assign(d, { entries: full.entries, eased: undefined })); }}>Use full weights</button></>
          )}
        </p>
      )}
      {loaded && loaded.length < 5 && w.entries.some((e) => e.sets.some((x) => x.carried && !x.done)) && (
        <p className="carried-hint small">Grey numbers are from last time. Tick to keep them, or tap to change.</p>
      )}

      <div className="entry-list" ref={listRef}>
      {blocks.map((block) => isShrunk(block.id) ? (
        <DoneRow key={`done-${block.id}`} block={block} tag={tags[w.entries.indexOf(block.entries[0])]} onOpen={() => openBlock(block.id)} />
      ) : (
        <Fragment key={block.id}>
          {block.entries.map((entry) => {
            const i = w.entries.indexOf(entry);
            const byHand = left.includes(block.id) && openIds.includes(block.id);
            return (
              <EntryCard
                key={entry.id}
                entry={entry}
                occurrence={occurrenceOf(w.entries, i)}
                warmedUp={w.entries.slice(0, i).some((x) => x.exerciseId === entry.exerciseId && x.sets.some((s) => s.type === 'warmup'))}
                workoutId={w.id}
                templateId={w.templateId}
                group={groups[i]}
                prs={prs}
                nextSetId={nextSetId}
                openSet={openSet}
                startOpen={byHand && block.entries.length === 1}
                onShrink={byHand ? () => closeBlock(block.id) : undefined}
                recordFor={(set) => recordHint(w, entry, set, history)}
                onSwap={() => setSwapFor(entry.id)}
                onOpen={() => setDetail(entry.exerciseId)}
                onMenu={() => setMenu(entry.id)}
                onComplete={(s, last) => completeSet(entry, s, last)}
                onChange={(fn) =>
                  update((d) => {
                    fn(d.entries.find((e) => e.id === entry.id)!);
                  })
                }
              />
            );
          })}
        </Fragment>
      ))}
      </div>

      <div className="row-2">
        <button className="btn block" onClick={() => setPicker({})}>
          <Icon name="plus" size={18} /> Add exercises
        </button>
        {w.entries.length > 1 && (
          <button className="btn block" onClick={() => setReorder(true)}>
            <Icon name="grip" size={18} /> Reorder
          </button>
        )}
      </div>
      <label className="notes">
        Workout notes
        <textarea rows={2} defaultValue={w.notes} onBlur={(e) => update((d) => void (d.notes = e.target.value))} />
      </label>

      <button className="btn primary block big finish-bottom" onClick={() => setEnding(true)}>
        Finish workout
      </button>
      {tools && <ToolsSheet onClose={() => setTools(false)} />}
      {reorder && (
        <ReorderSheet
          title="Reorder exercises"
          items={w.entries.map((e) => ({ id: e.id, label: entryName(byId, e), supersetId: e.supersetId }))}
          onSave={(ids, ss) =>
            update((d) => {
              d.entries.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
              for (const e of d.entries) e.supersetId = ss.get(e.id) ?? null;
            })
          }
          onClose={() => setReorder(false)}
        />
      )}
      {swapFor && (
        <SwapSheet
          exerciseId={w.entries.find((e) => e.id === swapFor)?.exerciseId ?? ''}
          exclude={w.entries.map((e) => e.exerciseId)}
          notes={w.entries.find((e) => e.id === swapFor)?.notes}
          note={w.entries.find((e) => e.id === swapFor)?.sets.some((x) => x.done) ? 'Sets already ticked off stay with the first exercise. The rest move to the new one.' : 'The sets, rest and target move to the new exercise.'}
          onPick={(id, name) => { const at = swapFor; setSwapFor(null); void swapTo(at, id, name); }}
          onSearch={() => { setPicker({ replace: swapFor }); setSwapFor(null); }}
          onClose={() => setSwapFor(null)}
        />
      )}
      {picker && <ExercisePicker single={!!picker.replace} title={picker.replace ? 'Replace exercise' : 'Add exercises'} onPick={addExercises} onClose={() => setPicker(null)} />}
      {detail && <ExerciseDetail id={detail} onClose={() => setDetail(null)} liveTemplateId={w.templateId} liveWorkoutId={w.id} />}

      {menuEntry && (
        <Sheet title={entryName(byId, menuEntry)} onClose={() => setMenu(null)}>
          <label>
            Rest after each set
            <select
              value={menuEntry.restSec}
              onChange={(e) => update((d) => void (d.entries[menuIndex].restSec = Number(e.target.value)))}
            >
              {[0, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map((s) => (
                <option key={s} value={s}>{s === 0 ? 'No timer' : formatClock(s)}</option>
              ))}
            </select>
          </label>
          {!menuEntry.timed && <RangeEditor
            entry={menuEntry}
            templateName={w.templateId ? w.name : null}
            onSave={(range, toTemplate) => {
              update((d) => void (d.entries[menuIndex].repRange = range));
              if (toTemplate && w.templateId) {
                const occ = w.entries.slice(0, menuIndex).filter((x) => x.exerciseId === menuEntry.exerciseId).length;
                void setTemplateRepRange(w.templateId, menuEntry.exerciseId, occ, range);
              }
            }}
          />}
          <div className="range-row">
            <span className="grow">Count this exercise in</span>
            <div className="seg count-seg">
              {[false, true].map((timed) => (
                <button
                  key={String(timed)}
                  className={!!menuEntry.timed === timed ? 'on' : ''}
                  onClick={() => {
                    update((d) => setTimed(d.entries[menuIndex], timed));
                    if (w.templateId) void setTemplateTimed(w.templateId, menuEntry.exerciseId, w.entries.slice(0, menuIndex).filter((x) => x.exerciseId === menuEntry.exerciseId).length, timed);
                  }}
                >
                  {timed ? 'Time' : 'Reps'}
                </button>
              ))}
            </div>
          </div>
          <label>
            Notes for this exercise
            <textarea rows={2} defaultValue={menuEntry.notes} onBlur={(e) => update((d) => void (d.entries[menuIndex].notes = e.target.value))} />
          </label>
          <div className="menu-buttons">
            {menuIndex < w.entries.length - 1 && (
              <button className="btn block" onClick={() => update((d) => toggleSupersetWithNext(d, menuIndex))}>
                {groups[menuIndex].linkedNext ? 'Unlink from the next exercise' : 'Superset with the next exercise'}
              </button>
            )}
            <button className="btn block" onClick={() => { setMenu(null); setReorder(true); }}>
              Reorder exercises
            </button>
            <button className="btn block" onClick={() => { setSwapFor(menuEntry.id); setMenu(null); }}>
              <Icon name="swap" size={18} /> Swap exercise (machine busy)
            </button>
            {menuEntry.sets.length > 0 && (
              <button
                className="btn block"
                onClick={() => {
                  const { id, sets } = menuEntry;
                  const at = sets.length - 1;
                  const gone = sets[at];
                  const inEntry = (fn: (e: WorkoutEntry) => void) => update((d) => { const e = d.entries.find((x) => x.id === id); if (e) fn(e); });
                  inEntry((e) => void e.sets.splice(at, 1));
                  setMenu(null);
                  offerUndo(`Set ${at + 1} removed`, () => inEntry((e) => void e.sets.splice(Math.min(at, e.sets.length), 0, gone)));
                }}
              >
                Remove last set
              </button>
            )}
            <button
              className="btn block danger-text"
              onClick={() => {
                const gone = menuEntry;
                const at = menuIndex;
                update((d) => void d.entries.splice(at, 1));
                setMenu(null);
                offerUndo(`${exerciseName(byId, gone.exerciseId)} removed`, () => update((d) => void d.entries.splice(Math.min(at, d.entries.length), 0, gone)));
              }}
            >
              Remove exercise
            </button>
          </div>
          <p className="muted small">In a superset the rest timer only starts after the last exercise of the group.</p>
        </Sheet>
      )}

      {big && (
        <BigView
          w={w}
          onTick={completeSet}
          onChangeSet={(entryId, setId, patch) =>
            update((d) => {
              const x = d.entries.find((e) => e.id === entryId)?.sets.find((y) => y.id === setId);
              if (x) Object.assign(x, patch);
            })
          }
          onClose={() => setBig(false)}
        />
      )}
      {ending && (
        <FinishSheet
          w={w}
          onClose={() => setEnding(false)}
          onFinish={async (drop, times) => {
            await queue.flush();
            const done = await finishWorkout(times ? { ...w, startedAt: times.startedAt } : w, drop, times?.endedAt);
            stopRest();
            void cloudBackup();
            // Still inside the Finish tap, so iPhone lets the app hand over to Shortcuts.
            if (done && settings.healthAuto && settings.healthShortcut && canHandOver(done, settings.healthDated)) location.href = shortcutUrl(settings.healthShortcut, done, settings.healthDated);
            dismissUndo();
            onEnd(done, w);
          }}
          onDiscard={async () => {
            await queue.flush().catch(() => {});
            await discardWorkout(w.id);
            stopRest();
            dismissUndo();
            onEnd(null);
          }}
        />
      )}
    </section>
  );
}

const DOUBLE_TAP_MS = 700;
/** From ticking a set to moving on to the next exercise. */
const FOLLOW_MS = 450;
/** A panel is open, or reps in reserve are being picked. */
const busy = () => !!document.querySelector('.stp-backdrop, .sheet-backdrop') || document.activeElement?.tagName === 'SELECT';
/** From finishing an exercise to shrinking the one finished before it. */
const SHRINK_MS = 750;

/** An exercise or superset left behind: one line, opened again by a tap. */
function DoneRow({ block, tag, onOpen }: { block: Block; tag: string | null; onOpen: () => void }) {
  const { byId } = useExercises();
  const sets = block.entries.reduce((n, e) => n + e.sets.filter((s) => roleOf(e.sets) === 'warmup' || s.type !== 'warmup').length, 0);
  const names = block.entries.map((e) => entryName(byId, e)).join(', ');
  return (
    <button className={`card done-row ${tag ? 'superset' : ''}`} data-flip={block.id} data-entry={block.id} onClick={onOpen} aria-label={`${tag ? `Superset ${tag[0]}, ` : ''}${names}, ${plural(sets, 'set')} done. Show`}>
      <Icon name="check" size={16} />
      {tag && <span className="ro-tag">{tag[0]}</span>}
      <span className="done-row-name">{names}</span>
      <span className="muted">{plural(sets, 'set')}</span>
    </button>
  );
}

function EntryCard({
  entry,
  occurrence,
  warmedUp,
  workoutId,
  templateId,
  group,
  prs,
  nextSetId,
  openSet,
  startOpen,
  onShrink,
  recordFor,
  onSwap,
  onOpen,
  onMenu,
  onComplete,
  onChange
}: {
  entry: WorkoutEntry;
  /** Which time this exercise appears in the workout in the same role (0 = first). */
  occurrence: number;
  /** An earlier card already holds the warm ups for this exercise. */
  warmedUp: boolean;
  workoutId: string;
  templateId: string | null;
  group: { tag: string | null; size: number; inGroup: boolean; first: boolean; last: boolean; linkedNext: boolean };
  prs: Map<string, PRKind[]>;
  /** The set to do next, marked in the list. */
  nextSetId: string | null;
  /** The set to open the panel for, when it changes. */
  openSet: { id: string; at: number } | null;
  /** Shows its sets right away, although finished. */
  startOpen: boolean;
  /** Opened from its one line: folds the whole exercise or superset back to it. */
  onShrink?: () => void;
  recordFor: (set: LoggedSet) => ReturnType<typeof recordHint>;
  onSwap: () => void;
  onOpen: () => void;
  onMenu: () => void;
  onComplete: (s: LoggedSet, last: LastEntry) => void;
  onChange: (fn: (e: WorkoutEntry) => void) => void;
}) {
  const { byId } = useExercises();
  const { unit, weightStep, collapseDone } = useSettings();
  const role = roleOf(entry.sets);
  const last = useLiveQuery(() => lastEntryFor(entry.exerciseId, workoutId, templateId, occurrence, role), [entry.exerciseId, workoutId, templateId, occurrence, role]);
  const [editId, setEditId] = useState<string | null>(null);
  useEffect(() => {
    // Only for a move just made: a card drawn again later (reordered, regrouped) leaves it.
    if (openSet && Date.now() - openSet.at < 1000 && entry.sets.some((s) => s.id === openSet.id && !s.done)) setEditId(openSet.id);
  }, [openSet]);
  // The set to do next is never left blank when there is something to go by (3.6.1), also in a
  // workout begun on an older version. Runs once per set, so numbers cleared by hand stay cleared.
  const nextHere = entry.sets.findIndex((s) => s.id === nextSetId);
  const historyIn = last !== undefined;
  useEffect(() => {
    const sug = historyIn && nextHere >= 0 ? suggestForSet(entry, nextHere, last?.entry.sets ?? [], last?.other) : null;
    if (!sug) return;
    const { from, ...nums } = sug;
    onChange((e) => {
      const s = e.sets.find((x) => x.id === nextSetId);
      if (s && !s.done && s.weightKg == null && s.reps == null && s.sec == null) Object.assign(s, nums, { carried: from === 'earlier-set' ? undefined : true });
    });
  }, [nextHere >= 0 ? nextSetId : null, historyIn]);
  // Only a set ticked off just now gets the check animation, not ones already done.
  const [pop, setPop] = useState<string | null>(null);
  // After the weight of one set changes: offer it to the sets still to do.
  const spread = useSpread([entry], (_, to) => onChange((e) => { for (const x of e.sets) if (to.has(x.id) && !x.done) { x.weightKg = to.get(x.id)!; x.carried = undefined; } }));
  // A second tap straight after ticking is a double tap, not a change of mind (3.3.1).
  const justTicked = useRef({ id: '', at: 0 });
  const tick = (s: LoggedSet) => {
    if (s.done && justTicked.current.id === s.id && Date.now() - justTicked.current.at < DOUBLE_TAP_MS) return;
    if (!s.done) justTicked.current = { id: s.id, at: Date.now() };
    if (!s.done) haptic();
    if (!s.done) spread.ticked(s.id);
    setPop(s.done ? null : s.id);
    onComplete(s, last);
  };
  const removeSet = (i: number) => {
    const set = entry.sets[i];
    if (!set) return;
    onChange((e) => void e.sets.splice(i, 1));
    offerUndo(`Set ${i + 1} removed`, () => onChange((e) => void e.sets.splice(Math.min(i, e.sets.length), 0, set)));
  };
  const [toolsFor, setToolsFor] = useState<{ w: number | null; r: number | null } | null>(null);
  const kit = useBarAndPlates();
  const ex = byId.get(entry.exerciseId);
  const usesBar = usesBarbell(ex);
  const editIndex = entry.sets.findIndex((x) => x.id === editId);
  const editSet = editIndex >= 0 ? entry.sets[editIndex] : null;
  const stepperInfo = (w: number | null, r: number | null, sec: number | null) => {
    const parts: string[] = [];
    if (sec != null && sec >= 60) parts.push(fmtSec(sec));
    const pl = usesBar ? plateLine(w, kit.bar, kit.plates) : null;
    if (pl) parts.push(`Each side: ${pl}`);
    const e = r != null && r <= 12 ? epley1RM(w, r) : null;
    if (e) parts.push(`Est. 1RM ${Math.round(e)}`);
    return parts.length ? parts.join(' · ') : null;
  };
  const shown = (kg: number | null) => (toDisplay(kg, unit) != null ? Number(formatWeight(kg, unit)) : null);
  // Plates per side, written small under the weight: "45+25". Nothing for the empty bar.
  const perSide = (v: number | null) => {
    if (v == null || v <= kit.bar) return null;
    const line = plateLine(v, kit.bar, kit.plates);
    return line ? line.replace(/ \(.*\)$/, '').replace(/ \+ /g, '+') : null;
  };
  const lastSets = last?.entry.sets.filter((s) => s.done) ?? [];
  // Progression hint: every working set hit the top of the range last time.
  const [hintGone, setHintGone] = useState(false);
  const range = rangeFor(entry);
  const hint = last?.other ? null : progressionHint(range, lastSets, fromDisplay(weightStep, unit) ?? 0);
  // Every working set done today at the top of the range: next time goes up a step.
  const stepKg = fromDisplay(weightStep, unit) ?? 0;
  const topNow = topOfRange(range, entry.sets);
  const nextKg = topNow ? Math.max(...entry.sets.filter((x) => x.done && x.type !== 'warmup' && x.type !== 'drop').map((x) => x.weightKg ?? 0)) + stepKg : null;
  const hintSets = hint ? entry.sets.filter((x) => !x.done && x.type !== 'warmup' && x.type !== 'drop' && x.weightKg != null && Math.abs(x.weightKg - hint.fromKg) < 0.01) : [];
  const showHint = !!hint && !hintGone && hintSets.length > 0;
  // Warm ups, offered until the first set is ticked: the ones logged last time, scaled
  // to today's top working weight, or the standard ramp for barbell lifts.
  const history = useLiveQuery(() => finishedWorkouts(), []);
  const workKg = Math.max(0, ...entry.sets.filter((x) => x.type !== 'warmup' && x.type !== 'drop').map((x) => x.weightKg ?? 0));
  const offerWarm = !warmedUp && workKg > 0 && !entry.sets.some((x) => x.type === 'warmup' || x.done);
  const past = useMemo(() => (offerWarm && history ? findPastWarmups(history, entry.exerciseId) : null), [offerWarm, history, entry.exerciseId]);
  const today = shown(workKg) ?? 0;
  const fromPast = past
    ? scaleWarmups(
        past.sets.map((x) => ({ weight: shown(x.weightKg), reps: x.reps })),
        shown(past.workKg) ?? 0,
        today,
        (w) => (usesBar ? loadable(w, kit.bar, kit.plates) : roundToStep(w, weightStep)),
        usesBar ? kit.bar : undefined
      )
    : [];
  const warmups = !offerWarm ? [] : fromPast.length ? fromPast : usesBar ? warmupPlan(today, kit.bar, kit.plates) : [];
  const warmSource = !warmups.length ? null : fromPast.length && past
    ? `Like ${fmtDate(past.date, { month: 'short', day: 'numeric' })}${Math.abs((shown(past.workKg) ?? 0) - today) < 0.01 ? '' : `, scaled from ${shown(past.workKg)} to ${today} ${unit}`}`
    : null;
  const cls = ['card', 'entry', group.inGroup ? 'superset' : '', group.first ? 'ss-first' : '', group.last ? 'ss-last' : ''].join(' ');
  const swaps = useMemo(() => programSwapNames(entry.notes).length, [entry.notes]);
  const note = useMemo(() => noteWithoutSwaps(entry.notes), [entry.notes]);
  const record = useMemo(() => (editSet && !editSet.done ? recordFor(editSet) : null), [editSet]);
  let workingIndex = 0;
  // Compared with the same workout last time (not numbers borrowed from another day).
  const vs = last && !last.other ? compareWithLast(entry.sets, lastSets) : null;
  const unitDiff = (kg: number) => `${kg > 0 ? '+' : '−'}${formatWeight(Math.abs(kg), unit)} ${unit}`;
  const vsText = !vs ? null : vs.weightKg !== 0 ? unitDiff(vs.weightKg) : vs.reps !== 0 ? `${vs.reps > 0 ? '+' : '−'}${vs.timed ? fmtSec(Math.abs(vs.reps)) : `${Math.abs(vs.reps)} ${Math.abs(vs.reps) === 1 ? 'rep' : 'reps'}`}` : 'Matched';
  const vsDir = !vs ? '' : vs.weightKg > 0 || (vs.weightKg === 0 && vs.reps > 0) ? 'up' : vs.weightKg < 0 || vs.reps < 0 ? 'down' : 'same';
  // Fold up once every set is ticked off, unless opened again by a tap.
  const finished = entry.sets.length > 0 && entry.sets.every((x) => x.done);
  const [unfolded, setUnfolded] = useState(startOpen);
  useEffect(() => { if (!finished) setUnfolded(false); }, [finished]);
  const folded = collapseDone !== false && finished && !unfolded;
  const doneSets = entry.sets.filter((x) => x.done && (role === 'warmup' || x.type !== 'warmup'));
  const bestNow = bestSet(entry.sets);

  return (
    <div className={`${cls} ${folded ? 'folded' : ''}`} data-flip={entry.id} data-entry={entry.id}>
      {group.first && group.tag && (
        <div className="ss-label">
          Superset {group.tag[0]} <span className="ss-sub">{group.size} exercises, rest after the last</span>
          {onShrink && <button className="link small ss-shrink" onClick={onShrink}>Fold up</button>}
        </div>
      )}
      <div className="entry-head">
        {group.tag && <span className="ro-tag">{group.tag}</span>}
        <button className="link grow left" onClick={onOpen}>
          {entryName(byId, entry)}
        </button>
        {group.linkedNext ? (
          <span className="muted small rest-chip">No rest</span>
        ) : entry.restSec > 0 && (
          <button className="muted small rest-chip" aria-label="Start rest timer now" onClick={() => { unlockAudio(); startRest(entry.restSec, exerciseName(byId, entry.exerciseId)); }}>
            <Icon name="timer" size={14} /> {formatClock(entry.restSec)}
          </button>
        )}
        <button className="icon-btn" aria-label="Exercise options" onClick={onMenu}>
          <Icon name="more" />
        </button>
      </div>
      {folded && (
        <div className="entry-sum">
          <button className="entry-sum-main" onClick={() => setUnfolded(true)} aria-label="Show sets">
            <Icon name="check" size={16} /> {plural(doneSets.length, role === 'warmup' ? 'warm up set' : 'set')}
            {bestNow && <span className="muted"> · best {setText(bestNow, unit)}</span>}
          </button>
          {vsText && <span className={`vs-pill ${vsDir}`}>{vsText} vs last time</span>}
        </div>
      )}
      <div className="entry-body" aria-hidden={folded}>
      <div className="entry-body-in">
      {finished && unfolded && collapseDone !== false && (
        <button className="link small fold-again" onClick={onShrink && !group.inGroup ? onShrink : () => setUnfolded(false)}>Fold up</button>
      )}
      {(entry.target || range || (swaps > 0 && !finished)) && (
        <div className="goal-line">
          <p className="target small">
            {entry.target ?? (range ? `Aim for ${range.low} to ${range.high} reps` : '')}
            {entry.target && range && !entry.target.includes(`${range.low}-${range.high}`) ? `. Aim for ${range.low} to ${range.high} reps` : ''}
          </p>
          {swaps > 0 && !finished && !folded && (
            <button className="link small swap-link" onClick={onSwap} aria-label={`${plural(swaps, 'swap option')} in the program`}>
              <Icon name="swap" size={16} /> Swap
            </button>
          )}
        </div>
      )}
      {topNow && nextKg != null && (
        <div className="tip-row">
          <Icon name="up" size={16} />
          <span className="grow">Hit {range!.high} on every set. Next time {formatWeight(nextKg, unit)} {unit} × {range!.low}.</span>
        </div>
      )}
      {note && <p className="muted small">{note}</p>}
      {showHint && hint && (
        <div className="tip-row">
          <Icon name="up" size={16} />
          <span className="grow">Hit {hint.range.high} on every set</span>
          <button
            className="tip-go"
            aria-label={`Use ${formatWeight(hint.toKg, unit)} ${unit} for ${hint.range.low} reps`}
            onClick={() =>
              onChange((e) => {
                for (const x of e.sets) {
                  if (!x.done && x.type !== 'warmup' && x.type !== 'drop' && x.weightKg != null && Math.abs(x.weightKg - hint.fromKg) < 0.01) {
                    x.weightKg = hint.toKg;
                    x.reps = hint.range.low;
                    x.carried = true;
                  }
                }
              })
            }
          >
            Go to {formatWeight(hint.toKg, unit)} × {hint.range.low}
          </button>
          <button className="icon-btn" aria-label="Not today" onClick={() => setHintGone(true)}><Icon name="close" size={14} /></button>
        </div>
      )}
      {warmups.length > 0 && (
        <button
          className="tip-row warm"
          onClick={() =>
            onChange((e) => {
              const add = warmups.map((x) => ({ ...blankSet(), type: 'warmup' as const, weightKg: fromDisplay(x.weight, unit), reps: x.reps }));
              e.sets.unshift(...add);
            })
          }
        >
          <Icon name="plus" size={14} />
          <span className="grow">
            Warm up <span className="tip-dim">{warmups.map((x) => `${x.weight ?? 'BW'} × ${x.reps}`).join(', ')}</span>
            {past && fromPast.length > 0 && <span className="tip-src">{warmSource}</span>}
          </span>
        </button>
      )}
      {last?.other && (
        <p className="other-src small">
          New to this workout. Numbers are from {last.workout.name || 'another workout'}, {fmtDate(last.workout.startedAt, { month: 'short', day: 'numeric' })}.
        </p>
      )}
      <div className="set-grid head">
        <span>Set</span>
        <span>Last</span>
        <span>{unit}</span>
        <span>{entry.timed ? 'Time' : range ? <><i>Reps </i>{range.low}-{range.high}</> : 'Reps'}</span>
        <span>RIR</span>
        <span />
      </div>
      {entry.sets.map((s, i) => {
        const label = s.type === 'normal' ? String(++workingIndex) : TYPE_LABEL[s.type];
        // Line up with last time by set type, so added warm ups do not shift the working sets.
        const prev = lastSets.filter((x) => x.type === s.type)[entry.sets.slice(0, i).filter((x) => x.type === s.type).length];
        const pr = prs.get(s.id);
        return (
          <SwipeRow key={s.id} rightLabel={s.done ? 'Not done' : 'Done'} leftLabel="Delete" onRight={() => tick(s)} onLeft={() => removeSet(i)}>
            <div data-set={s.id} className={`set-grid ${s.done ? 'done' : ''} ${nextSetId === s.id ? 'next' : ''} ${editId === s.id ? 'editing' : ''}`}>
              <button
                className={`set-type t-${s.type}`}
                aria-label={`Set ${i + 1} type ${s.type}, tap to change`}
                onClick={() => onChange((e) => void (e.sets[i].type = nextType(s.type)))}
              >
                {label}
              </button>
              <button
                className={last?.other ? 'prev other' : 'prev'}
                disabled={!prev}
                onClick={() =>
                  prev &&
                  onChange((e) => {
                    e.sets[i].weightKg = prev.weightKg;
                    // Reps and seconds are not mixed up when the exercise was switched since.
                    if (!entry.timed) e.sets[i].reps = prev.reps;
                    else if (prev.sec != null) e.sets[i].sec = prev.sec;
                    e.sets[i].carried = undefined;
                  })
                }
              >
                {prev ? setText(prev, unit, { noUnit: true }) : '-'}
              </button>
              <button className={`num ${s.carried && !s.done ? 'carried' : ''} ${sizeClass(shown(s.weightKg))}`} aria-label={`Set ${i + 1} weight`} onClick={(ev) => { keepRowAbovePanel(ev.currentTarget); setEditId(s.id); }}>
                {shown(s.weightKg) ?? ''}
                {usesBar && perSide(shown(s.weightKg)) && <span className="per-side">{perSide(shown(s.weightKg))}</span>}
              </button>
              <button className={`num ${s.carried && !s.done ? 'carried' : ''} ${range && s.done && s.type !== 'warmup' && s.reps != null ? (s.reps >= range.high ? 'r-top' : s.reps < range.low ? 'r-low' : '') : ''} ${s.done && s.reps == null && s.sec == null ? 'no-reps' : ''} ${sizeClass(repsText(s, entry.timed))}`} aria-label={`Set ${i + 1} ${entry.timed ? 'time' : 'reps'}`} onClick={(ev) => { keepRowAbovePanel(ev.currentTarget); setEditId(s.id); }}>
                {repsText(s, entry.timed)}
              </button>
              <RirSelect rpe={s.rpe} label={`Set ${i + 1} reps in reserve`} onChange={(v) => onChange((e) => void (e.sets[i].rpe = v))} />
              <button className={`check ${s.done ? 'on' : ''} ${s.done && pop === s.id ? 'pop' : ''}`} aria-label={s.done ? 'Mark set not done' : 'Mark set done'} onClick={() => tick(s)}>
                <Icon name="check" size={22} />
              </button>
            </div>
            {pr && s.done && (
              <div className={`pr-line ${pop === s.id ? 'burst' : ''}`}>
                <Icon name="trophy" size={14} /> {pr.map((p) => PR_LABEL[p]).join(', ')}
              </div>
            )}
            {spread.setId === s.id && !editSet && spread.node}
          </SwipeRow>
        );
      })}
      {editSet && (
        <SetStepper
          title={`${entryName(byId, entry)} · set ${editIndex + 1}`}
          unit={unit}
          weight={shown(editSet.weightKg)}
          reps={editSet.reps}
          weightStep={weightStep}
          done={editSet.done}
          onWeight={(v) => { spread.changing(editSet); onChange((e) => { const x = e.sets.find((y) => y.id === editSet.id); if (x) { x.weightKg = fromDisplay(v, unit); x.carried = undefined; } }); }}
          onReps={(v) => onChange((e) => { const x = e.sets.find((y) => y.id === editSet.id); if (x) { x.reps = v == null ? null : Math.round(v); x.carried = undefined; } })}
          onTick={() => tick(editSet)}
          onClose={() => setEditId(null)}
          timed={entry.timed ? { sec: editSet.sec ?? null, onSec: (v) => onChange((e) => { const x = e.sets.find((y) => y.id === editSet.id); if (x) { x.sec = v; x.reps = null; x.carried = undefined; } }) } : undefined}
          offer={spread.setId === editSet.id && spread.node}
          record={record && recordText(record, editSet.reps)}
          offerHint={hasSetsLeft(entry.sets, editSet.id) ? 'Change the weight to use it on the sets left too.' : undefined}
          info={stepperInfo(shown(editSet.weightKg), editSet.reps, editSet.sec ?? null)}
          onTools={() => { setToolsFor({ w: shown(editSet.weightKg), r: editSet.reps }); setEditId(null); }}
        />
      )}
      {toolsFor && <ToolsSheet weight={toolsFor.w} reps={toolsFor.r} onClose={() => setToolsFor(null)} />}
      <div className="entry-foot">
        <button className="link" onClick={() => onChange((e) => void e.sets.push({ ...blankSet(e.sets[e.sets.length - 1]), ...(role === 'warmup' ? { type: 'warmup' as const } : {}) }))}>
          <Icon name="plus" size={16} /> Add set
        </button>
        {vsText && !folded && <span className={`vs-pill ${vsDir}`}>{vsText} vs last time</span>}
      </div>
      </div>
      </div>
    </div>
  );
}

/** What a set's reps box says: reps, a time, or a question when it was ticked off without either. */
function repsText(s: LoggedSet, timed?: boolean): string {
  if (s.sec != null) return fmtSec(s.sec);
  if (s.reps != null) return timed ? `${s.reps} reps` : String(s.reps);
  return s.done ? (timed ? 'time?' : 'reps?') : '';
}

/** Longer entries get smaller figures so nothing is cut off. */
function sizeClass(v: string | number | null | undefined): string {
  const n = String(v ?? '').length;
  return /[a-z?]/i.test(String(v ?? '')) || n > 5 ? 'len6' : n > 3 ? 'len5' : '';
}

const RECORD_NAME: Record<PRKind, string> = { weight: 'heaviest weight', '1rm': 'estimated 1RM', volume: 'weight × reps in one set', reps: 'most reps at this weight', time: 'longest time' };

/** What the set being entered needs for a record, or which one it would set as it stands. */
function recordText(r: NonNullable<ReturnType<typeof recordHint>>, reps: number | null): string {
  const what = RECORD_NAME[r.kinds.includes('weight') ? 'weight' : r.kinds.includes('1rm') ? '1rm' : r.kinds[0]];
  return reps != null && reps >= r.reps ? `Would be a record: ${what}` : `${plural(r.reps, 'rep')} would be a record: ${what}`;
}

/** "at 6:42 p.m., 3 h 5 min ago", with the day when it was not today. */
function when(iso: string, now: number): string {
  const today = new Date(iso).toDateString() === new Date(now).toDateString();
  return `${today ? '' : `${fmtDate(iso)} `}at ${fmtTime(iso)}, ${formatDuration(now - new Date(iso).getTime())} ago`;
}

function FinishSheet({ w, onClose, onFinish, onDiscard }: { w: Workout; onClose: () => void; onFinish: (drop: boolean, times?: { startedAt: string; endedAt: string }) => Promise<void>; onDiscard: () => Promise<void> }) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (f: () => Promise<void>, failed: string) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      await f();
    } catch {
      setErr(failed);
      setBusy(false);
    }
  };
  const noReps = w.entries.reduce((n, e) => n + e.sets.filter((s) => s.done && s.type !== 'warmup' && !s.reps && !s.sec).length, 0);
  const open = w.entries.reduce((n, e) => n + e.sets.filter((s) => !s.done).length, 0);
  const done = workoutSetCount(w);
  // Finished late: it ends at the last ticked set unless told otherwise.
  const [openedAt] = useState(() => Date.now());
  const last = lastTickAt(w);
  const late = !!last && idleMs(w, openedAt) >= FORGOTTEN_MS;
  const [end, setEnd] = useState<'last' | 'now' | 'edit'>(late ? 'last' : 'now');
  const [times, setTimes] = useState<{ startedAt: string; endedAt: string } | null>({ startedAt: w.startedAt, endedAt: late ? last! : new Date(openedAt).toISOString() });
  const chosen = end === 'now' ? undefined : end === 'last' ? { startedAt: w.startedAt, endedAt: last! } : times;
  const length = (to: string) => formatDuration(new Date(to).getTime() - new Date(w.startedAt).getTime());
  return (
    <Sheet title="Finish workout" onClose={onClose}>
      <p>
        {plural(done, 'set')} done.{open > 0 ? ` ${plural(open, 'set')} not ticked off will be left out.` : ''}
      </p>
      {end === 'edit' ? (
        <TimesEditor startedAt={times?.startedAt ?? w.startedAt} endedAt={times?.endedAt ?? null} onChange={setTimes} />
      ) : (
        <div className="end-pick">
          {late && (
            <>
              <p className="small warn">Your last set was {when(last!, openedAt)}.</p>
              <div className="seg">
                <button className={end === 'last' ? 'on' : ''} onClick={() => setEnd('last')}>End at last set</button>
                <button className={end === 'now' ? 'on' : ''} onClick={() => setEnd('now')}>End now</button>
              </div>
            </>
          )}
          <p className="small muted">
            {fmtTime(w.startedAt)} to {end === 'last' ? fmtTime(last!) : 'now'}, {length(end === 'last' ? last! : new Date(openedAt).toISOString())}.{' '}
            <button className="link-btn" onClick={() => { setTimes({ startedAt: w.startedAt, endedAt: end === 'last' ? last! : new Date(openedAt).toISOString() }); setEnd('edit'); }}>Edit times</button>
          </p>
        </div>
      )}
      {noReps > 0 && <p className="small warn">{plural(noReps, 'ticked set')} {noReps === 1 ? 'has' : 'have'} no reps or time, so {noReps === 1 ? 'it does' : 'they do'} not count toward sets, volume or records.</p>}
      {err && <p className="small warn" role="alert">{err}</p>}
      <button className="btn primary block big" disabled={done === 0 || busy || (end === 'edit' && !times)} onClick={() => run(() => onFinish(true, chosen ?? undefined), 'The phone did not save it. Nothing is lost while this stays open. Try again in a moment.')}>
        {busy ? 'Saving' : 'Finish and save'}
      </button>
      {done === 0 && <p className="muted small">Tick off at least one set to save this workout.</p>}
      <button className="btn block" onClick={onClose}>
        Keep going
      </button>
      {confirmDiscard ? (
        <button className="btn block danger" disabled={busy} onClick={() => run(onDiscard, 'The phone did not delete it. Try again in a moment.')}>
          Yes, delete this workout
        </button>
      ) : (
        <button className="btn block danger-text" onClick={() => setConfirmDiscard(true)}>
          Discard workout
        </button>
      )}
    </Sheet>
  );
}

function Summary({ w, planned, onDone }: { w: Workout; planned: Workout; onDone: () => void }) {
  const settingsNow = useSettings();
  const { unit } = settingsNow;
  const { byId } = useExercises();
  const history = useLiveQuery(() => finishedWorkouts(), []) ?? [];
  const prs = prsInWorkout(w, history);
  const factor = useLoadFactor();
  const cmp = compareWorkout(w, history, factor);
  const [saved, setSaved] = useState(false);
  const [name, setName] = useState(w.name);
  const shareOn = settingsNow.shareCard !== false;
  const share = (kind: 'workout' | 'record') => {
    // The card is always drawn dark, so use the bright accent even in the light theme.
    const acc = accentOf(settingsNow.accent);
    const best = bestSet;
    const lines =
      kind === 'record'
        ? prList.map(({ ex, s, kinds }) => ({ name: ex, best: setText(s, unit), pr: kinds.map((k) => PR_LABEL[k]).join(', ') }))
        : w.entries
            .map((e) => ({ e, b: best(e.sets) }))
            .filter((x) => x.b)
            .map(({ e, b }) => {
              const pr = prList.find((p) => p.s.id === b!.id || e.sets.some((x) => x.id === p.s.id));
              return { name: exerciseName(byId, e.exerciseId), best: setText(b!, unit), pr: pr ? PR_LABEL[pr.kinds[0]] : undefined };
            });
    return shareCard({
      kind,
      title: w.name,
      date: fmtDate(w.startedAt, { weekday: 'long', month: 'long', day: 'numeric' }),
      durationMs: cmp.durationMs,
      sets: cmp.sets,
      volumeKg: cmp.volumeKg,
      unit,
      lines,
      accent: acc.hex,
      accentRgb: acc.rgb
    });
  };
  const prList = w.entries.flatMap((e) =>
    e.sets.filter((s) => prs.has(s.id)).map((s) => ({ ex: exerciseName(byId, e.exerciseId), s, kinds: prs.get(s.id)! }))
  );
  const title = splitTitle(w.name.replace(/^day\s*\d+\s*[:.-]\s*/i, '') || w.name);
  return (
    <section>
      <FinishCelebration prs={prList.length} />
      <header className="fin">
        <span className="hero-label"><Icon name="check" size={14} /> Workout saved</span>
        <h1>{title.main}</h1>
        <div className="small muted">
          {[title.tag, fmtDate(w.startedAt, { weekday: 'short', month: 'short', day: 'numeric' }), cmp.previous && `compared with ${fmtDate(cmp.previous.startedAt, { month: 'short', day: 'numeric' })}`].filter(Boolean).join(' · ')}
        </div>
        <div className="fin-nums">
          <div>
            <strong><CountUp value={cmp.durationMs} format={(v) => formatDuration(v)} /></strong>
            <span>Time</span>
            {cmp.prevDurationMs != null && <Delta v={Math.round((cmp.durationMs - cmp.prevDurationMs) / 60000)} text={(d) => `${d > 0 ? '+' : '−'}${Math.abs(d)} min`} neutral />}
          </div>
          <div>
            <strong><CountUp value={cmp.sets} format={(v) => Math.round(v)} /></strong>
            <span>Sets</span>
            {cmp.prevSets != null && <Delta v={cmp.sets - cmp.prevSets} text={(d) => `${d > 0 ? '+' : '−'}${Math.abs(d)}`} />}
          </div>
          <div>
            <strong><CountUp value={cmp.volumeKg} format={(v) => formatTotal(v, unit)} /></strong>
            <span>{unit} lifted</span>
            {cmp.prevVolumeKg != null && (
              <Delta v={Math.round(toDisplay(cmp.volumeKg - cmp.prevVolumeKg, unit) ?? 0)} text={(d) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${formatTotal(Math.abs(cmp.volumeKg - cmp.prevVolumeKg!), unit, true)}`} />
            )}
          </div>
        </div>
      </header>
      {prList.length > 0 && (
        <div className="card records">
          <div className="panel-head">
            <h3><Icon name="trophy" size={18} /> {prList.length === 1 ? 'New record' : `${prList.length} new records`}</h3>
          </div>
          <ul className="list">
            {prList.map(({ ex, s, kinds }) => (
              <li key={s.id}>
                <span className="grow">
                  <span className="clamp trow-name">{ex}</span>
                  <span className="muted small">{kinds.map((k) => PR_LABEL[k]).join(', ')}</span>
                </span>
                <strong className="rec-val">{setText(s, unit)}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      <MusclesWorked w={w} />
      {cmp.exercises.length > 0 && (
        <div className="card sum-list">
          <div className="sum-row head">
            <span>Best set</span>
            <span>Today</span>
            <span>{cmp.previous ? 'Last time' : ''}</span>
          </div>
          {cmp.exercises.map((x) => (
            <div key={x.entryId} className="sum-row">
              <span className="clamp">{exerciseName(byId, x.exerciseId)}</span>
              <span className={`trend-${x.trend}`}>
                {x.trend === 'up' ? '\u25B2 ' : x.trend === 'down' ? '\u25BC ' : ''}
                {setText(x.now, unit, { noUnit: true })}
              </span>
              <span className="muted">{x.before ? setText(x.before, unit, { noUnit: true }) : cmp.previous ? 'New' : ''}</span>
            </div>
          ))}
          {cmp.previous && (
            <p className="muted small sum-foot">
              {plural(cmp.exercises.filter((x) => x.trend === 'up').length, 'lift')} up, {cmp.exercises.filter((x) => x.trend === 'same').length} the same, {cmp.exercises.filter((x) => x.trend === 'down').length} down.
            </p>
          )}
        </div>
      )}
      {!w.templateId && !saved && (
        <div className="card">
          <label>
            Save as a template
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button
            className="btn block"
            onClick={async () => {
              await templateFromWorkout(w, name.trim() || w.name);
              setSaved(true);
            }}
          >
            Save template
          </button>
        </div>
      )}
      {saved && <p className="muted">Template saved.</p>}
      {shareOn && (
        <div className="share-row">
          <button className="btn block" onClick={() => void share('workout')}>
            <Icon name="share" size={18} /> Share workout
          </button>
          {prList.length > 0 && (
            <button className="btn block" onClick={() => void share('record')}>
              <Icon name="trophy" size={18} /> Share record
            </button>
          )}
        </div>
      )}
      <TemplateChanges w={planned} saved={w} />
      <SendToHealthButton w={w} />
      <BackupNudge />
      <button className="btn primary block big" onClick={onDone}>
        Done
      </button>
    </section>
  );
}

/** The muscles this workout trained, on the figure and as a short list. */
function MusclesWorked({ w }: { w: Workout }) {
  const { byId } = useExercises();
  const sets = useMemo(() => muscleSets([w], (id) => byId.get(id), new Date(0), new Date(8e15)), [w, byId]);
  const top = [...sets].sort((a, b) => b[1] - a[1]);
  if (!top.length) return null;
  return (
    <div className="card worked">
      <BodyMap values={sets} label="Muscles this workout trained" />
      <ul className="worked-list small">
        <li className="worked-head">Muscles worked</li>
        {top.slice(0, 6).map(([m, n]) => (
          <li key={m}><span>{titleCase(m)}</span><strong>{plural(n, 'set')}</strong></li>
        ))}
        {top.length > 6 && <li className="muted">and {top.length - 6} more</li>}
      </ul>
    </div>
  );
}

/** After finishing, offers to carry exercise changes back into the template it started from. */
function TemplateChanges({ w, saved }: { w: Workout; saved: Workout }) {
  const { byId } = useExercises();
  const t = useLiveQuery(() => (w.templateId ? db.templates.get(w.templateId) : undefined), [w.templateId]);
  const [state, setState] = useState<'ask' | 'naming' | 'updated' | 'saved' | 'skipped'>('ask');
  const [name, setName] = useState(`${w.name} (new)`);
  const d = t ? diffFromTemplate(t, w) : null;
  if (!t || state === 'skipped') return null;
  if (state === 'updated') return <p className="muted card">{t.name} updated. Next time it starts with these exercises.</p>;
  if (state === 'saved') return <p className="muted card">Saved as a new template.</p>;
  if (!d) return null;
  const names = (ids: string[]) => ids.map((id) => exerciseName(byId, id)).join(', ');
  return (
    <div className="card tpl-changes">
      <h3>You changed this workout</h3>
      <ul className="plain small">
        {d!.added.length > 0 && <li><span className="chg add">Added</span> {names(d!.added)}</li>}
        {d!.removed.length > 0 && <li><span className="chg rem">Removed</span> {names(d!.removed)}</li>}
        {d!.reordered && <li><span className="chg ord">Moved</span> Exercise order changed</li>}
      </ul>
      {state === 'naming' ? (
        <>
          <label>
            New template name
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button className="btn primary block" onClick={async () => { await templateFromWorkout(w, name.trim() || saved.name); setState('saved'); }}>
            Save new template
          </button>
          <button className="btn block" onClick={() => setState('ask')}>Back</button>
        </>
      ) : (
        <>
          <button className="btn primary block" onClick={async () => { await updateTemplateFromWorkout(t, w); setState('updated'); }}>
            Update {t.name}
          </button>
          <button className="btn block" onClick={() => setState('naming')}>Save as a new template</button>
          <button className="btn block muted" onClick={() => setState('skipped')}>Keep the template as it is</button>
        </>
      )}
    </div>
  );
}


/** A small change line under a stat: green up, red down; neutral for time. */
function Delta({ v, text, neutral }: { v: number; text: (d: number) => string; neutral?: boolean }) {
  const cls = v === 0 || neutral ? 'muted' : v > 0 ? 'ok' : 'down';
  return <span className={`delta small ${cls}`}>{v === 0 ? 'Same as last' : `${text(v)} vs last`}</span>;
}

function BackupNudge() {
  return <BackupReminder className="card" />;
}

/** Rep range for one exercise: low and high, saved on the workout and, if wanted, its template. */
function RangeEditor({ entry, templateName, onSave }: { entry: WorkoutEntry; templateName: string | null; onSave: (r: { low: number; high: number } | null, toTemplate: boolean) => void }) {
  const current = rangeFor(entry);
  const [toTemplate, setToTemplate] = useState(true);
  const set = (low: number | null, high: number | null) => {
    if (low == null || high == null) return onSave(null, toTemplate);
    onSave({ low: Math.min(low, high), high: Math.max(low, high) }, toTemplate);
  };
  return (
    <div className="range-edit">
      <div className="range-row">
        <span className="grow">Rep range</span>
        <select aria-label="Lowest reps" value={current?.low ?? ''} onChange={(e) => set(e.target.value ? Number(e.target.value) : null, current?.high ?? (Number(e.target.value) + 2))}>
          <option value="">Not set</option>
          {REP_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <span className="muted">to</span>
        <select aria-label="Highest reps" value={current?.high ?? ''} onChange={(e) => set(current?.low ?? Math.max(1, Number(e.target.value) - 2), e.target.value ? Number(e.target.value) : null)}>
          <option value="">-</option>
          {REP_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </div>
      {templateName && (
        <label className="inline small">
          Keep it for {templateName}
          <input type="checkbox" checked={toTemplate} onChange={(e) => setToTemplate(e.target.checked)} />
        </label>
      )}
      <p className="muted small">When every set reaches the top of the range, Repwell suggests the next weight up.{!entry.repRange && current ? ' Read from the target for now.' : ''}</p>
    </div>
  );
}
