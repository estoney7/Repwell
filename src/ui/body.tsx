import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import {
  bodyEntries,
  changeOver,
  cmFromDisplay,
  cmToDisplay,
  dayTime,
  deleteBody,
  displayMetric,
  lastValues,
  lengthUnit,
  localDay,
  MEASURES,
  metricLabel,
  metricsWithData,
  metricUnit,
  rollingAverage,
  saveBody,
  series,
  syncProfileWeight,
  type BodyEntry,
  type BodyMetric,
  type Measure,
  type Point
} from '../lib/body';
import { fromDisplay, KG_PER_LB } from '../lib/calc';
import type { Unit } from '../lib/types';
import { fmtDate, Icon, NumberBox, plural, Sheet, useSettings } from './common';
import { saveSettings } from '../lib/db';
import { Stepper } from './stepper';
import { offerUndo } from '../lib/undo';

const DAY = 86400000;
const r1 = (n: number) => Math.round(n * 10) / 10;
const lbOrKg = (kg: number, u: Unit) => r1(u === 'kg' ? kg : kg / KG_PER_LB);
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(r1(n))}`;
const dayLabel = (day: string, today = localDay()) =>
  day === today ? 'Today' : day === localDay(new Date(Date.now() - DAY)) ? 'Yesterday' : fmtDate(new Date(dayTime(day)).toISOString(), { weekday: 'short', month: 'short', day: 'numeric' });

export const useBody = () => useLiveQuery(() => bodyEntries(), []);

/**
 * Weigh in: one screen, prefilled with the last weight, so a normal day is
 * plus or minus a couple of taps and Save. Measurements and body fat sit below,
 * folded away unless that day already has some.
 */
export function WeighInSheet({ day: startDay, onClose }: { day?: string; onClose: () => void }) {
  const { unit } = useSettings();
  const entries = useBody();
  if (!entries) return null;
  return <WeighInForm key={startDay ?? 'today'} entries={entries} startDay={startDay ?? localDay()} unit={unit} onClose={onClose} />;
}

function WeighInForm({ entries, startDay, unit, onClose }: { entries: BodyEntry[]; startDay: string; unit: Unit; onClose: () => void }) {
  const [day, setDay] = useState(startDay);
  const existing = entries.find((e) => e.date === day) ?? null;
  const prev = lastValues(entries, day);
  const lu = lengthUnit(unit);

  // Display unit values. A day with an entry shows what was logged; a new day starts from the last weight.
  const init = (e: BodyEntry | null) => ({
    weight: e?.weightKg != null ? lbOrKg(e.weightKg, unit) : prev.weightKg != null ? lbOrKg(prev.weightKg, unit) : null,
    fat: e?.bodyFat ?? null,
    sizes: Object.fromEntries(MEASURES.map((m) => [m.key, cmToDisplay(e?.sizesCm[m.key], unit)])) as Record<Measure, number | null>
  });
  const [vals, setVals] = useState(() => init(existing));
  const latest = useRef(vals);
  latest.current = vals;
  const { bodyMeasures = ['waist'] } = useSettings();
  const [choosing, setChoosing] = useState(false);
  const [loadedDay, setLoadedDay] = useState(day);
  if (loadedDay !== day) {
    setLoadedDay(day);
    setVals(init(existing));
  }

  const step = unit === 'kg' ? 0.1 : 0.2;
  const big = unit === 'kg' ? 0.5 : 1;
  // Fields shown: the ones chosen to track, plus any already filled in for this day.
  const showFat = bodyMeasures.includes('bodyFat') || vals.fat != null;
  const shown = MEASURES.filter((m) => bodyMeasures.includes(m.key) || vals.sizes[m.key] != null);
  const toggle = (k: string) => saveSettings({ bodyMeasures: bodyMeasures.includes(k) ? bodyMeasures.filter((x) => x !== k) : [...bodyMeasures, k] });

  const save = async () => {
    // A blurred field saves on blur; make sure a typed number is in before saving.
    (document.activeElement as HTMLElement | null)?.blur?.();
    await new Promise((r) => setTimeout(r, 0));
    const vals = latest.current;
    const sizesCm: Partial<Record<Measure, number | undefined>> = {};
    for (const m of MEASURES) sizesCm[m.key] = cmFromDisplay(vals.sizes[m.key], unit) ?? undefined;
    const weightKg = vals.weight != null && vals.weight > 0 ? fromDisplay(vals.weight, unit) : null;
    await saveBody(day, { weightKg, bodyFat: vals.fat != null && vals.fat > 0 && vals.fat < 75 ? vals.fat : null, sizesCm: sizesCm as Partial<Record<Measure, number>> });
    onClose();
  };

  const remove = async () => {
    if (!existing) return;
    const copy = existing;
    await deleteBody(existing.id);
    onClose();
    offerUndo(`${dayLabel(day)} removed`, async () => {
      await db.body.put(copy);
      await syncProfileWeight();
    });
  };

  return (
    <Sheet title={existing ? 'Body log' : 'Weigh in'} onClose={onClose}>
      <div className="body-day">
        <span className="body-day-name">{dayLabel(day)}</span>
        <input type="date" aria-label="Date" value={day} max={localDay()} onChange={(e) => e.target.value && setDay(e.target.value)} />
      </div>
      <Stepper label={`Bodyweight (${unit})`} value={vals.weight} step={step} big={big} onChange={(v) => setVals((x) => ({ ...x, weight: v }))} />
      <p className="muted small body-last">
        {existing
          ? `Logged ${dayLabel(day).toLowerCase() === 'today' ? 'today' : 'this day'}. Saving updates it.`
          : prev.weightKg != null
            ? `Starts from your last weight, ${lbOrKg(prev.weightKg, unit)} ${unit}.`
            : 'Tap the number to type your weight.'}
      </p>
      {(shown.length > 0 || showFat) && (
        <div className="body-grid">
          {shown.map((m) => (
            <label key={m.key} className="body-field">
              <span>{m.label} <em>{lu}, optional</em></span>
              <NumberBox
                label={`${m.label} in ${lu}`}
                value={vals.sizes[m.key]}
                placeholder={prev.sizesCm[m.key] != null ? String(cmToDisplay(prev.sizesCm[m.key], unit)) : ''}
                onChange={(v) => setVals((x) => ({ ...x, sizes: { ...x.sizes, [m.key]: v != null && v > 0 ? v : null } }))}
              />
            </label>
          ))}
          {showFat && (
            <label className="body-field">
              <span>Body fat <em>%, optional</em></span>
              <NumberBox label="Body fat percent" value={vals.fat} placeholder={prev.bodyFat != null ? String(prev.bodyFat) : ''} onChange={(v) => setVals((x) => ({ ...x, fat: v }))} />
            </label>
          )}
        </div>
      )}
      <button className="btn primary block big" onClick={save}>
        <Icon name="check" size={20} /> Save
      </button>
      <button className="link small body-choose" onClick={() => setChoosing(!choosing)} aria-expanded={choosing}>
        {choosing ? 'Done choosing' : 'Choose what to measure'}
      </button>
      {choosing && (
        <>
          <div className="chips wrap">
            {[...MEASURES.map((m) => [m.key, m.label] as const), ['bodyFat', 'Body fat'] as const].map(([k, label]) => (
              <button key={k} className={`chip ${bodyMeasures.includes(k) ? 'on' : ''}`} onClick={() => toggle(k)} aria-pressed={bodyMeasures.includes(k)}>{label}</button>
            ))}
          </div>
          <p className="muted small">Pick none to log weight only. Measure at the same spot each time, relaxed, before training.</p>
        </>
      )}
      {existing && (
        <button className="btn block danger-text" onClick={remove}>
          <Icon name="trash" size={18} /> Delete this day
        </button>
      )}
    </Sheet>
  );
}

/** Workout home: latest weight, the weekly trend and a one tap Weigh in. */
export function BodyCard() {
  const { unit } = useSettings();
  const entries = useBody();
  const [open, setOpen] = useState(false);
  if (!entries) return null;
  const pts = series(entries, 'weight');
  const latest = [...entries].reverse().find((e) => e.weightKg != null);
  const today = localDay();
  const doneToday = latest?.date === today;
  const avg = pts.length ? rollingAverage(pts) : [];
  const change = changeOver(pts, 30);
  return (
    <div className="panel body-card">
      <div className="panel-head">
        <h3>Body</h3>
        <a className="link small" href="#progress" onClick={() => sessionStorage.setItem('repwell.progressView', 'body')}>
          <Icon name="chart" size={16} /> Trend
        </a>
      </div>
      {latest ? (
        <div className="body-row">
          <div className="body-now">
            <strong>{lbOrKg(latest.weightKg!, unit)}</strong> <span className="muted">{unit}</span>
            <span className="muted small">{doneToday ? 'today' : dayLabel(latest.date, today).toLowerCase()}</span>
          </div>
          <div className="body-mini">
            <span><span className="muted small">7 day avg</span> {lbOrKg(avg[avg.length - 1].v, unit)}</span>
            {change != null && <span><span className="muted small">30 days</span> {signed(unit === 'kg' ? change : change / KG_PER_LB)} {unit}</span>}
          </div>
          <button className={`btn small ${doneToday ? '' : 'primary'}`} onClick={() => setOpen(true)}>
            {doneToday ? <><Icon name="check" size={16} /> Edit</> : 'Weigh in'}
          </button>
        </div>
      ) : (
        <div className="body-row">
          <p className="muted small grow">Track bodyweight and measurements. Takes a few seconds.</p>
          <button className="btn small primary" onClick={() => setOpen(true)}>Weigh in</button>
        </div>
      )}
      {open && <WeighInSheet onClose={() => setOpen(false)} />}
    </div>
  );
}

type Range = 30 | 90 | 365 | 0;
const RANGES: [Range, string][] = [[30, '1 mo'], [90, '3 mo'], [365, '1 yr'], [0, 'All']];

/** Progress, Body: chart for any logged measurement, plus the log itself. */
export function BodyView() {
  const { unit } = useSettings();
  const entries = useBody();
  const [metric, setMetric] = useState<BodyMetric>('weight');
  const [range, setRange] = useState<Range>(90);
  const [editing, setEditing] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const available = useMemo(() => (entries ? metricsWithData(entries) : []), [entries]);
  if (!entries) return null;
  const m: BodyMetric = available.includes(metric) ? metric : available[0] ?? 'weight';
  const all = series(entries, m);
  const avgAll = rollingAverage(all);
  const from = range ? Date.now() - range * DAY : 0;
  const pts = all.filter((p) => p.t >= from);
  const avg = avgAll.filter((p) => p.t >= from);
  const mu = metricUnit(m, unit);
  const disp = (v: number) => displayMetric(m, v, unit)!;
  const ch = changeOver(all, range || 100000);
  const newestFirst = [...entries].reverse();
  const shown = showAll ? newestFirst : newestFirst.slice(0, 20);

  const loggedToday = entries.some((e) => e.date === localDay());
  return (
    <>
      <button className={`btn block big ${loggedToday ? '' : 'primary'}`} onClick={() => setEditing(localDay())}>
        <Icon name={loggedToday ? 'check' : 'plus'} size={18} /> {loggedToday ? 'Edit today' : 'Weigh in'}
      </button>
      {entries.length === 0 ? (
        <div className="panel empty-state">
          <p>Log your weight now and then, and measurements when you like. A 7 day average smooths out the daily ups and downs of water and food.</p>
        </div>
      ) : (
        <div className="panel">
          <div className="panel-head">
            <h3>{metricLabel(m)}</h3>
            <span className="muted small">{plural(all.length, 'entry', 'entries')}</span>
          </div>
          {available.length > 1 && (
            <div className="chips metric-chips">
              {available.map((k) => (
                <button key={k} className={`chip ${k === m ? 'on' : ''}`} onClick={() => setMetric(k)}>{metricLabel(k)}</button>
              ))}
            </div>
          )}
          <div className="stat-grid three">
            <div><span className="muted small">Latest</span><strong>{all.length ? `${disp(all[all.length - 1].v)}` : '–'}<small> {mu}</small></strong></div>
            {m === 'weight' ? (
              <div><span className="muted small">7 day avg</span><strong>{avgAll.length ? disp(avgAll[avgAll.length - 1].v) : '–'}<small> {mu}</small></strong></div>
            ) : (
              <div><span className="muted small">First</span><strong>{all.length ? disp(all[0].v) : '–'}<small> {mu}</small></strong></div>
            )}
            <div>
              <span className="muted small">{range ? RANGES.find((r) => r[0] === range)![1] : 'All time'}</span>
              <strong>{ch == null ? '–' : signed(Math.sign(ch) * displayMetric(m, Math.abs(ch), unit)!)}<small> {ch == null ? '' : mu}</small></strong>
            </div>
          </div>
          <div className="chips">
            {RANGES.map(([r, label]) => (
              <button key={r} className={`chip ${r === range ? 'on' : ''}`} onClick={() => setRange(r)}>{label}</button>
            ))}
          </div>
          {pts.length < 2 ? (
            <p className="muted small">{all.length < 2 ? 'Log one more day to draw a chart.' : 'Fewer than 2 entries in this range. Pick a longer one.'}</p>
          ) : (
            <BodyChart pts={pts.map((p) => ({ t: p.t, v: disp(p.v) }))} avg={avg.map((p) => ({ t: p.t, v: displayMetric(m, p.v, unit)! }))} unit={mu} showAvg={m === 'weight'} />
          )}
        </div>
      )}
      {entries.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <h3>Log</h3>
            <span className="muted small">tap to edit</span>
          </div>
          <ul className="list compact">
            {shown.map((e) => (
              <li key={e.id}>
                <button className="trow" onClick={() => setEditing(e.date)}>
                  <span className="grow">
                    <span className="trow-name">{dayLabel(e.date)}</span>
                    {entrySummary(e, unit) && <span className="muted small clamp">{entrySummary(e, unit)}</span>}
                  </span>
                  {e.weightKg != null && <span className="lift-best">{lbOrKg(e.weightKg, unit)} <span className="muted small">{unit}</span></span>}
                  <Icon name="chevron" size={16} />
                </button>
              </li>
            ))}
          </ul>
          {newestFirst.length > shown.length && (
            <button className="link small" onClick={() => setShowAll(true)}>Show all {newestFirst.length}</button>
          )}
        </div>
      )}
      {editing && <WeighInSheet day={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function entrySummary(e: BodyEntry, unit: Unit) {
  const lu = lengthUnit(unit);
  const parts = MEASURES.filter((m) => e.sizesCm[m.key] != null).map((m) => `${m.label} ${cmToDisplay(e.sizesCm[m.key], unit)} ${lu}`);
  if (e.bodyFat != null) parts.unshift(`Body fat ${e.bodyFat}%`);
  if (!parts.length) return '';
  return `${parts.slice(0, 2).join(', ')}${parts.length > 2 ? `, ${parts.length - 2} more` : ''}`;
}

/** Dots for each day, a line for the 7 day average (weight), light grid with 3 labels. */
function BodyChart({ pts, avg, unit, showAvg }: { pts: Point[]; avg: Point[]; unit: string; showAvg: boolean }) {
  const W = 320, H = 150, L = 34, R = 8, T = 10, B = 20;
  const ys = [...pts.map((p) => p.v), ...(showAvg ? avg.map((p) => p.v) : [])];
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = Math.max((y1 - y0) * 0.12, 0.5);
  y0 -= pad;
  y1 += pad;
  const x0 = pts[0].t, x1 = pts[pts.length - 1].t;
  const sx = (t: number) => L + ((t - x0) / (x1 - x0 || 1)) * (W - L - R);
  const sy = (v: number) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);
  const line = (ps: Point[]) => ps.map((p, i) => `${i ? 'L' : 'M'}${sx(p.t).toFixed(1)},${sy(p.v).toFixed(1)}`).join(' ');
  const ticks = [y0 + (y1 - y0) * 0.15, (y0 + y1) / 2, y1 - (y1 - y0) * 0.15];
  const d0 = new Date(x0), d1 = new Date(x1);
  const fmt = (d: Date) => d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', ...(d0.getFullYear() !== d1.getFullYear() ? { year: '2-digit' } : {}) });
  return (
    <figure className="chart body-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${pts.length} entries, ${r1(Math.min(...pts.map((p) => p.v)))} to ${r1(Math.max(...pts.map((p) => p.v)))} ${unit}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} stroke="var(--line)" strokeWidth={1} />
            <text x={L - 4} y={sy(v) + 3.5} textAnchor="end" fontSize="10" fill="var(--muted)">{Math.abs(y1 - y0) < 6 ? r1(v) : Math.round(v)}</text>
          </g>
        ))}
        <text x={L} y={H - 5} fontSize="10" fill="var(--muted)">{fmt(d0)}</text>
        <text x={W - R} y={H - 5} fontSize="10" fill="var(--muted)" textAnchor="end">{fmt(d1)}</text>
        {!showAvg && <path d={line(pts)} fill="none" stroke="var(--accent)" strokeWidth={2} />}
        {pts.map((p) => (
          <circle key={p.t} cx={sx(p.t)} cy={sy(p.v)} r={showAvg ? 2.6 : 3} fill={showAvg ? 'var(--muted)' : 'var(--accent)'} opacity={showAvg ? 0.7 : 1} />
        ))}
        {showAvg && <path d={line(avg)} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinejoin="round" />}
      </svg>
      {showAvg && <figcaption className="muted small">Dots: each weigh in. Line: 7 day average.</figcaption>}
    </figure>
  );
}
