import { SwapSheet } from './swap';
import { rangeFor, REP_CHOICES } from '../lib/progression';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { newId, nowIso } from '../lib/ids';
import { fmtSec, guessTimed, secFromTarget } from '../lib/timed';
import { formatClock, formatWeight, fromDisplay, plannedMuscles } from '../lib/calc';
import { BodyMap } from './bodyMap';
import { moveWithSupersets, roleOf, supersetTags, toggleSupersetWithNext } from '../lib/workouts';
import type { Template, TemplateItem } from '../lib/types';
import { entryName, exerciseName, exerciseNames, Icon, NumberBox, Sheet, useExercises, useSettings, useUnsaved } from './common';
import { ExercisePicker } from './exercisePicker';
import { DemoButton, ExerciseDemo } from './exercises';
import { shortName, splitTitle } from './home';
import { ScheduleEditor, useSchedule } from './schedule';
import { moveItem, useDragReorder } from './reorder';
import { dismissUndo, offerUndo } from '../lib/undo';

export function TemplatesScreen({ title = 'Templates', seg }: { title?: string; seg?: ReactNode } = {}) {
  const templates = (useLiveQuery(() => db.templates.orderBy('name').toArray(), []) ?? []).sort(
    (a, b) => (a.program ?? '~').localeCompare(b.program ?? '~') || (a.programOrder ?? 0) - (b.programOrder ?? 0) || a.name.localeCompare(b.name)
  );
  const [editing, setEditing] = useState<Template | null>(null);
  const { byId } = useExercises();
  const settings = useSettings();
  const blank = (): Template => ({ id: newId(), name: 'New template', notes: '', items: [], createdAt: nowIso(), updatedAt: nowIso() });
  const shown = templates.filter((t) => !t.archived);
  const hidden = templates.filter((t) => t.archived);
  const groups: [string, Template[]][] = [];
  for (const t of shown) {
    const g = groups.find(([p]) => p === (t.program ?? ''));
    if (g) g[1].push(t);
    else groups.push([t.program ?? '', [t]]);
  }
  return (
    <section>
      <header className="screen-head">
        <h1>{title}</h1>
        <button className="btn small" onClick={() => setEditing(blank())}>
          <Icon name="plus" size={16} /> New
        </button>
      </header>
      {seg}
      <ScheduleSummary programs={[...new Set(shown.map((t) => t.program).filter(Boolean))] as string[]} />
      {shown.length === 0 && <p className="muted">A template is a saved list of exercises and sets you can start in one tap.</p>}
      {groups.map(([program, list]) => (
        <div key={program} className="panel">
          <div className="panel-head">
            <h3>{program || 'My templates'}</h3>
            <span className="muted small">{list.length}</span>
          </div>
          <TemplateGroupList list={list} byId={byId} onOpen={(t) => setEditing(structuredClone(t))} />
        </div>
      ))}
      {hidden.length > 0 && (
        <details>
          <summary className="muted">Hidden templates ({hidden.length})</summary>
          <ul className="list">
            {hidden.map((t) => (
              <li key={t.id}>
                <button className="row" onClick={() => setEditing(structuredClone(t))}>{t.name}</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {editing && <TemplateEditor key={editing.id} initial={editing} defaultRest={settings.defaultRestSec} onClose={() => setEditing(null)} />}
    </section>
  );
}

/** Saves a new running order for one group: positions 1, 2, 3 in the order given. */
export async function saveTemplateOrder(ordered: Template[]) {
  const stamp = nowIso();
  const changed = ordered.map((t, i) => ({ ...t, programOrder: i + 1 })).filter((t, i) => ordered[i].programOrder !== t.programOrder);
  if (changed.length) await db.templates.bulkPut(changed.map((t) => ({ ...t, updatedAt: stamp })));
}

/** The muscles a template trains, as a small figure at the end of its row. */
function TemplateMap({ t, byId }: { t: Template; byId: ReturnType<typeof useExercises>['byId'] }) {
  const values = useMemo(() => plannedMuscles(t.items, (id) => byId.get(id)), [t, byId]);
  return values.size ? <BodyMap className="row-map" values={values} label={`${shortName(t)} trains`} /> : null;
}

/** One group of templates; press the grip on the right of a row and drag it up or down. */
function TemplateGroupList({ list, byId, onOpen }: { list: Template[]; byId: ReturnType<typeof useExercises>['byId']; onOpen: (t: Template) => void }) {
  const ref = useRef<HTMLUListElement>(null);
  // Show the new order straight away; the database catches up a moment later.
  const [rows, setRows] = useState(list);
  useEffect(() => setRows(list), [list.map((t) => `${t.id}:${t.programOrder}:${t.updatedAt}`).join('|')]);
  useDragReorder(ref, (from, to) => {
    const next = moveItem(rows, from, to);
    setRows(next);
    void saveTemplateOrder(next);
  });
  const many = rows.length > 1;
  return (
    <ul className="list compact tpl-order" ref={ref}>
      {rows.map((t, i) => (
        <li key={t.id}>
          <button className="trow" onClick={() => onOpen(t)}>
            {t.program ? <span className="order">{many ? i + 1 : t.programOrder ?? 1}</span> : <span className="order blank"><Icon name="list" size={15} /></span>}
            <span className="grow">
              <span className="clamp trow-name">{splitTitle(shortName(t)).main}</span>
              <span className="muted small clamp">{[splitTitle(shortName(t)).tag, ...exerciseNames(byId, t.items)].filter(Boolean).join(' · ') || 'No exercises'}</span>
            </span>
            <TemplateMap t={t} byId={byId} />
          </button>
          {many && <span className="ro-grip" data-own-drag="" aria-label={`Drag to move ${t.name}`}><Icon name="grip" size={22} /></span>}
        </li>
      ))}
    </ul>
  );
}

function TemplateEditor({ initial, defaultRest, onClose }: { initial: Template; defaultRest: number; onClose: () => void }) {
  const [t, setT] = useState(initial);
  const [picking, setPicking] = useState(false);
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const [searchFor, setSearchFor] = useState<string | null>(null);
  const swapItem = (itemId: string, exerciseId: string | undefined) =>
    edit((d) => {
      const it = d.items.find((x) => x.id === itemId);
      if (it && exerciseId) it.exerciseId = exerciseId;
    });
  const [menu, setMenu] = useState<string | null>(null);
  const [demo, setDemo] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) => setExpanded((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const listRef = useRef<HTMLDivElement>(null);
  useDragReorder(listRef, (from, to) => setT((p) => ({ ...p, items: moveWithSupersets(p.items, from, to) })));
  useEffect(() => () => dismissUndo(), []);
  const { byId } = useExercises();
  const { unit } = useSettings();
  const edit = (fn: (d: Template) => void) =>
    setT((p) => {
      const d = structuredClone(p);
      fn(d);
      return d;
    });
  // Counted in seconds or reps: the choice made here, else a time in the target or the kind of exercise.
  const isTimed = (item: TemplateItem) => item.timed ?? (secFromTarget(item.target) != null || guessTimed(byId.get(item.exerciseId)));
  const tags = supersetTags(t.items);
  const menuIndex = t.items.findIndex((x) => x.id === menu);
  const menuItem = menuIndex >= 0 ? t.items[menuIndex] : null;
  const menuLinked = !!menuItem?.supersetId && t.items[menuIndex + 1]?.supersetId === menuItem.supersetId;
  const save = async () => {
    const next = { ...t, updatedAt: nowIso() };
    // A template that is new to its group goes to the end of the running order.
    if (!next.programOrder || (next.program ?? '') !== (initial.program ?? '')) {
      const others = (await db.templates.toArray()).filter((x) => x.id !== t.id && !x.archived && (x.program ?? '') === (next.program ?? ''));
      next.programOrder = Math.max(0, ...others.map((x) => x.programOrder ?? 0)) + 1;
    }
    await db.templates.put(next);
    onClose();
  };
  const guard = useUnsaved(JSON.stringify(t) !== JSON.stringify(initial), () => void save(), onClose);
  return (
    <Sheet tall title="Template" onClose={onClose} {...guard} actions={<button className="btn small primary" onClick={save}>Save</button>}>
      <label>
        Name
        <input value={t.name} onChange={(e) => edit((d) => void (d.name = e.target.value))} />
      </label>
      <label>
        Program
        <input value={t.program ?? ''} placeholder="Optional" onChange={(e) => edit((d) => void (d.program = e.target.value || undefined))} />
        <span className="muted small">To change the running order, drag the grip on the Templates list.</span>
      </label>
      <label>
        Notes
        <textarea rows={2} value={t.notes} onChange={(e) => edit((d) => void (d.notes = e.target.value))} />
      </label>
      <div className="tpl-list-head">
        <h3>Exercises</h3>
        <span className="muted small">{t.items.length ? 'Tap to edit sets. Drag the grip to move.' : ''}</span>
      </div>
      <div className="tpl-list" ref={listRef}>
        {t.items.map((item, i) => {
          const tag = tags[i];
          const linked = !!item.supersetId && t.items[i + 1]?.supersetId === item.supersetId;
          const first = !!item.supersetId && t.items[i - 1]?.supersetId !== item.supersetId;
          const inGroup = !!item.supersetId && (t.items[i - 1]?.supersetId === item.supersetId || t.items[i + 1]?.supersetId === item.supersetId);
          const open = expanded.has(item.id);
          const timed = isTimed(item);
          const reps = timed ? [] : item.sets.filter((x) => x.type !== 'warmup' && x.reps != null).map((x) => x.reps);
          const secs = timed ? item.sets.filter((x) => x.type !== 'warmup' && x.sec).map((x) => fmtSec(x.sec!)) : [];
          const warm = item.sets.filter((x) => x.type === 'warmup').length;
          const summary = [
            `${item.sets.length} ${item.sets.length === 1 ? 'set' : 'sets'}`,
            reps.length ? `${[...new Set(reps)].length === 1 ? reps[0] : reps.join(', ')} reps` : '',
            secs.length ? ([...new Set(secs)].length === 1 ? secs[0] : secs.join(', ')) : timed ? 'timed' : '',
            warm ? `${warm} warm up` : '',
            item.restSec ? `rest ${formatClock(item.restSec)}` : 'no timer'
          ].filter(Boolean).join(' · ');
          return (
            <div key={item.id} className={`card tpl-item ${inGroup ? 'superset' : ''} ${first && inGroup ? 'ss-first' : ''} ${linked ? 'ss-linked' : ''} ${open ? 'open' : ''}`}>
              <div className="tpl-item-head">
                <button className="tpl-item-main" aria-expanded={open} onClick={() => toggle(item.id)}>
                  {tag ? <span className="ro-tag">{tag}</span> : <span className="tpl-num">{i + 1}</span>}
                  <span className="grow">
                    {first && inGroup && <span className="ss-label">Superset {tag?.[0]}</span>}
                    <span key={item.exerciseId} className="clamp tpl-name swap-in">{entryName(byId, item)}</span>
                    <span className="muted small clamp">{summary}</span>
                    {item.target && <span className="target small clamp">{item.target}</span>}
                    {item.repRange && !timed && <span className="target small clamp">Aim for {item.repRange.low} to {item.repRange.high} reps</span>}
                  </span>
                </button>
                <button className="icon-btn" aria-label="Exercise options" onClick={() => setMenu(item.id)}>
                  <Icon name="more" />
                </button>
                <span className="ro-grip" data-own-drag="" aria-label="Drag to move"><Icon name="grip" size={22} /></span>
              </div>
              {i < t.items.length - 1 && (
                <button
                  className={`ro-link ${linked ? 'on' : ''}`}
                  aria-label={linked ? 'Split superset here' : 'Superset with the next exercise'}
                  aria-pressed={linked}
                  onClick={() => edit((d) => toggleSupersetWithNext(d, i))}
                >
                  <Icon name="link" size={14} />
                </button>
              )}
              {open && (
                <div className="tpl-item-body">
                  <DemoButton id={item.exerciseId} onOpen={() => setDemo(item.exerciseId)} />
                  <input
                    className="target-input"
                    aria-label="Target"
                    placeholder="Target shown while lifting, e.g. 3 x 6-8"
                    value={item.target ?? ''}
                    onChange={(e) => edit((d) => void (d.items[i].target = e.target.value || undefined))}
                  />
                  <div className="range-row">
                    <span className="grow small">Count in</span>
                    <div className="seg count-seg">
                      {[false, true].map((v) => (
                        <button key={String(v)} className={timed === v ? 'on' : ''} aria-pressed={timed === v} onClick={() => edit((d) => void (d.items[i].timed = v))}>
                          {v ? 'Time' : 'Reps'}
                        </button>
                      ))}
                    </div>
                  </div>
                  {!timed && <div className="range-row">
                    <span className="grow small">Rep range</span>
                    <select
                      aria-label="Lowest reps"
                      value={item.repRange?.low ?? ''}
                      onChange={(e) => edit((d) => {
                        const v = Number(e.target.value);
                        d.items[i].repRange = e.target.value ? { low: v, high: Math.max(v + 1, d.items[i].repRange?.high ?? v + 2) } : null;
                      })}
                    >
                      <option value="">{rangeFor(item) && !item.repRange ? `From target` : 'Not set'}</option>
                      {REP_CHOICES.slice(0, -1).map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    <span className="muted small">to</span>
                    <select
                      aria-label="Highest reps"
                      value={item.repRange?.high ?? ''}
                      onChange={(e) => edit((d) => {
                        const v = Number(e.target.value);
                        d.items[i].repRange = e.target.value ? { low: Math.min(v - 1, d.items[i].repRange?.low ?? Math.max(1, v - 2)), high: v } : null;
                      })}
                    >
                      <option value="">-</option>
                      {REP_CHOICES.slice(1).map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </div>}
                  <div className="set-grid tpl head">
                    <span>Set</span>
                    <span>Target {unit}</span>
                    <span>{timed ? 'Seconds' : 'Reps'}</span>
                    <span>Warm up</span>
                  </div>
                  {item.sets.map((x, si) => (
                    <div key={si} className="set-grid tpl">
                      <span className="muted">{si + 1}</span>
                      <NumberBox
                        label="Target weight"
                        placeholder="Last"
                        value={x.weightKg == null ? null : Number(formatWeight(x.weightKg, unit))}
                        onChange={(v) => edit((d) => void (d.items[i].sets[si].weightKg = fromDisplay(v, unit)))}
                      />
                      {timed ? (
                        <NumberBox label="Target seconds" placeholder="Last" value={x.sec ?? null} onChange={(v) => edit((d) => void (d.items[i].sets[si].sec = v ? Math.round(v) : null))} />
                      ) : <NumberBox label="Target reps" value={x.reps} onChange={(v) => edit((d) => void (d.items[i].sets[si].reps = v == null ? null : Math.round(v)))} />}
                      <input
                        type="checkbox"
                        aria-label="Warm up set"
                        checked={x.type === 'warmup'}
                        onChange={(e) => edit((d) => void (d.items[i].sets[si].type = e.target.checked ? 'warmup' : 'normal'))}
                      />
                    </div>
                  ))}
                  <div className="entry-foot">
                    <button className="link" onClick={() => edit((d) => void d.items[i].sets.push({ ...(d.items[i].sets[d.items[i].sets.length - 1] ?? { reps: 8, weightKg: null, rpe: null }), type: roleOf(d.items[i].sets) === 'warmup' ? 'warmup' : 'normal' }))}>
                      <Icon name="plus" size={16} /> Add set
                    </button>
                    {item.sets.length > 1 && (
                      <button className="link muted" onClick={() => edit((d) => void d.items[i].sets.pop())}>
                        Remove set
                      </button>
                    )}
                  </div>
                  <label className="inline">
                    Rest
                    <select value={item.restSec} onChange={(e) => edit((d) => void (d.items[i].restSec = Number(e.target.value)))}>
                      {[0, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map((r) => (
                        <option key={r} value={r}>{r === 0 ? 'No timer' : formatClock(r)}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button className="btn block" onClick={() => setPicking(true)}>
        <Icon name="plus" size={18} /> Add exercises
      </button>
      <p className="muted small">Leave target weight blank to fill in what you lifted last time.</p>
      <button
        className="btn block danger-text"
        onClick={async () => {
          await db.templates.put({ ...t, archived: !t.archived, updatedAt: nowIso() });
          onClose();
        }}
      >
        {t.archived ? 'Show template again' : 'Hide template'}
      </button>
      {menuItem && (
        <Sheet title={entryName(byId, menuItem)} onClose={() => setMenu(null)}>
          <div className="menu-buttons">
            <button className="btn block" onClick={() => { setDemo(menuItem.exerciseId); setMenu(null); }}>
              How to do it (demo and video)
            </button>
            <button className="btn block" onClick={() => { setSwapFor(menuItem.id); setMenu(null); }}>
              Swap for another exercise
            </button>
            <button className="btn block" onClick={() => { setExpanded((p) => new Set(p).add(menuItem.id)); setMenu(null); }}>
              Edit sets, target and rest
            </button>
            {menuIndex < t.items.length - 1 && (
              <button className="btn block" onClick={() => { edit((d) => toggleSupersetWithNext(d, menuIndex)); setMenu(null); }}>
                {menuLinked ? 'Unlink from the next exercise' : 'Superset with the next exercise'}
              </button>
            )}
            <button className="btn block" onClick={() => { edit((d) => void d.items.splice(menuIndex + 1, 0, { ...structuredClone(menuItem), id: newId(), supersetId: null })); setMenu(null); }}>
              Duplicate
            </button>
            <button
              className="btn block danger-text"
              onClick={() => {
                const gone = menuItem;
                const at = menuIndex;
                edit((d) => void d.items.splice(at, 1));
                setMenu(null);
                offerUndo(`${exerciseName(byId, gone.exerciseId)} removed`, () => edit((d) => void d.items.splice(Math.min(at, d.items.length), 0, gone)));
              }}
            >
              Remove from template
            </button>
          </div>
          <p className="muted small">Swapping keeps the sets, target, rest and position.</p>
        </Sheet>
      )}
      {demo && <ExerciseDemo id={demo} onClose={() => setDemo(null)} />}
      {swapFor && (
        <SwapSheet
          exerciseId={t.items.find((x) => x.id === swapFor)?.exerciseId ?? ''}
          exclude={t.items.map((x) => x.exerciseId)}
          notes={t.items.find((x) => x.id === swapFor)?.notes}
          note="Swapping keeps the sets, target, rest and position."
          onPick={(id) => { swapItem(swapFor, id); setSwapFor(null); }}
          onSearch={() => { setSearchFor(swapFor); setSwapFor(null); }}
          onClose={() => setSwapFor(null)}
        />
      )}
      {searchFor && (
        <ExercisePicker
          single
          title="Swap exercise"
          onClose={() => setSearchFor(null)}
          onPick={([exerciseId]) => {
            swapItem(searchFor, exerciseId);
            setSearchFor(null);
          }}
        />
      )}
      {picking && (
        <ExercisePicker
          onClose={() => setPicking(false)}
          onPick={(ids) => {
            edit((d) =>
              d.items.push(
                ...ids.map((exerciseId) => {
                  const timed = guessTimed(byId.get(exerciseId));
                  return {
                    id: newId(),
                    exerciseId,
                    restSec: defaultRest,
                    supersetId: null,
                    notes: '',
                    ...(timed ? { timed: true } : {}),
                    sets: Array.from({ length: 3 }, () => ({ reps: timed ? null : 8, ...(timed ? { sec: 30 } : {}), weightKg: null, rpe: null, type: 'normal' as const }))
                  };
                })
              )
            );
            setPicking(false);
          }}
        />
      )}
    </Sheet>
  );
}

function ScheduleSummary({ programs }: { programs: string[] }) {
  const s = useSchedule();
  const [open, setOpen] = useState(false);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const text =
    s.mode === 'off'
      ? 'No schedule'
      : s.mode === 'interval'
        ? `Every ${s.intervalDays === 1 ? 'day' : s.intervalDays === 2 ? 'other day' : 'third day'}`
        : s.weekdays.map((d) => days[d]).join(', ') || 'No days picked';
  return (
    <div className="panel">
      <button className="trow" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="order blank"><Icon name="calendar" size={16} /></span>
        <span className="grow">
          <span className="trow-name">Schedule</span>
          <span className="muted small clamp">{text}{s.mode !== 'off' ? ` · ${s.program ?? programs[0] ?? 'no program'}` : ''}</span>
        </span>
        <span className="link small">{open ? 'Done' : 'Edit'}</span>
      </button>
      {open && <ScheduleEditor programs={programs} />}
    </div>
  );
}
