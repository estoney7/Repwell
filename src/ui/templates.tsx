import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { newId, nowIso } from '../lib/ids';
import { formatClock, formatWeight, fromDisplay } from '../lib/calc';
import { toggleSupersetWithNext } from '../lib/workouts';
import type { Template } from '../lib/types';
import { exerciseName, Icon, NumberBox, Sheet, useExercises, useSettings } from './common';
import { ExercisePicker } from './exercisePicker';
import { shortName } from './home';
import { ScheduleEditor, useSchedule } from './schedule';

export function TemplatesScreen() {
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
        <h1>Templates</h1>
        <button className="btn small" onClick={() => setEditing(blank())}>
          <Icon name="plus" size={16} /> New
        </button>
      </header>
      <ScheduleSummary programs={[...new Set(shown.map((t) => t.program).filter(Boolean))] as string[]} />
      {shown.length === 0 && <p className="muted">A template is a saved list of exercises and sets you can start in one tap.</p>}
      {groups.map(([program, list]) => (
        <div key={program} className="panel">
          <div className="panel-head">
            <h3>{program || 'My templates'}</h3>
            <span className="muted small">{list.length}</span>
          </div>
          <ul className="list compact">
            {list.map((t) => (
              <li key={t.id}>
                <button className="trow" onClick={() => setEditing(structuredClone(t))}>
                  {t.programOrder ? <span className="order">{t.programOrder}</span> : <span className="order blank"><Icon name="list" size={15} /></span>}
                  <span className="grow">
                    <span className="clamp trow-name">{shortName(t)}</span>
                    <span className="muted small clamp">{t.items.map((i) => exerciseName(byId, i.exerciseId)).join(' · ') || 'No exercises'}</span>
                  </span>
                  <Icon name="chevron" size={18} />
                </button>
              </li>
            ))}
          </ul>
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

function TemplateEditor({ initial, defaultRest, onClose }: { initial: Template; defaultRest: number; onClose: () => void }) {
  const [t, setT] = useState(initial);
  const [picking, setPicking] = useState(false);
  const { byId } = useExercises();
  const { unit } = useSettings();
  const edit = (fn: (d: Template) => void) =>
    setT((p) => {
      const d = structuredClone(p);
      fn(d);
      return d;
    });
  const save = async () => {
    await db.templates.put({ ...t, updatedAt: nowIso() });
    onClose();
  };
  return (
    <Sheet title="Template" onClose={onClose} actions={<button className="btn small primary" onClick={save}>Save</button>}>
      <label>
        Name
        <input value={t.name} onChange={(e) => edit((d) => void (d.name = e.target.value))} />
      </label>
      <div className="two">
        <label>
          Program
          <input value={t.program ?? ''} placeholder="Optional" onChange={(e) => edit((d) => void (d.program = e.target.value || undefined))} />
        </label>
        <label>
          Order
          <input inputMode="numeric" value={t.programOrder ?? ''} onChange={(e) => edit((d) => void (d.programOrder = e.target.value ? Number(e.target.value) : undefined))} />
        </label>
      </div>
      <label>
        Notes
        <textarea rows={2} value={t.notes} onChange={(e) => edit((d) => void (d.notes = e.target.value))} />
      </label>
      {t.items.map((item, i) => {
        const linked = !!item.supersetId && t.items[i + 1]?.supersetId === item.supersetId;
        const first = !!item.supersetId && t.items[i - 1]?.supersetId !== item.supersetId;
        return (
          <div key={item.id} className={`card ${item.supersetId ? 'superset' : ''}`}>
            {first && <div className="ss-label">Superset</div>}
            <div className="entry-head">
              <strong className="grow">{exerciseName(byId, item.exerciseId)}</strong>
              <button className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => edit((d) => void d.items.splice(i - 1, 0, d.items.splice(i, 1)[0]))}>
                <Icon name="up" />
              </button>
              <button className="icon-btn" aria-label="Move down" disabled={i === t.items.length - 1} onClick={() => edit((d) => void d.items.splice(i + 1, 0, d.items.splice(i, 1)[0]))}>
                <Icon name="down" />
              </button>
              <button className="icon-btn" aria-label="Remove" onClick={() => edit((d) => void d.items.splice(i, 1))}>
                <Icon name="trash" />
              </button>
            </div>
            <input
              className="target-input"
              aria-label="Target"
              placeholder="Target shown while lifting, e.g. 3 x 6-8"
              value={item.target ?? ''}
              onChange={(e) => edit((d) => void (d.items[i].target = e.target.value || undefined))}
            />
            <div className="set-grid tpl head">
              <span>Set</span>
              <span>Target {unit}</span>
              <span>Reps</span>
              <span>Warmup</span>
            </div>
            {item.sets.map((s, si) => (
              <div key={si} className="set-grid tpl">
                <span className="muted">{si + 1}</span>
                <NumberBox
                  label="Target weight"
                  placeholder="Last"
                  value={s.weightKg == null ? null : Number(formatWeight(s.weightKg, unit))}
                  onChange={(v) => edit((d) => void (d.items[i].sets[si].weightKg = fromDisplay(v, unit)))}
                />
                <NumberBox label="Target reps" value={s.reps} onChange={(v) => edit((d) => void (d.items[i].sets[si].reps = v == null ? null : Math.round(v)))} />
                <input
                  type="checkbox"
                  aria-label="Warmup set"
                  checked={s.type === 'warmup'}
                  onChange={(e) => edit((d) => void (d.items[i].sets[si].type = e.target.checked ? 'warmup' : 'normal'))}
                />
              </div>
            ))}
            <div className="entry-foot">
              <button className="link" onClick={() => edit((d) => void d.items[i].sets.push({ ...(d.items[i].sets[d.items[i].sets.length - 1] ?? { reps: 8, weightKg: null, rpe: null }), type: 'normal' }))}>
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
                {[0, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map((s) => (
                  <option key={s} value={s}>{s === 0 ? 'No timer' : formatClock(s)}</option>
                ))}
              </select>
            </label>
            {i < t.items.length - 1 && (
              <button className="link" onClick={() => edit((d) => toggleSupersetWithNext(d, i))}>
                <Icon name="link" size={16} /> {linked ? 'Unlink from next' : 'Superset with next'}
              </button>
            )}
          </div>
        );
      })}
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
      {picking && (
        <ExercisePicker
          onClose={() => setPicking(false)}
          onPick={(ids) => {
            edit((d) =>
              d.items.push(
                ...ids.map((exerciseId) => ({
                  id: newId(),
                  exerciseId,
                  restSec: defaultRest,
                  supersetId: null,
                  notes: '',
                  sets: Array.from({ length: 3 }, () => ({ reps: 8, weightKg: null, rpe: null, type: 'normal' as const }))
                }))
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
        <span className="order blank"><Icon name="timer" size={15} /></span>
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
