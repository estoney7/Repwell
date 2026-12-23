import { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../lib/db';
import { takeSnapshot } from '../lib/backup';
import { newId, nowIso } from '../lib/ids';
import { formatWeight } from '../lib/calc';
import {
  buildWorkouts,
  detectFormat,
  distinctExerciseNames,
  FIELD_LABELS,
  fillTimes,
  findDuplicates,
  guessMapping,
  matchExercise,
  readImportFile,
  type DateOrder,
  type Field,
  type Mapping,
  type Table
} from '../lib/importer';
import { setText } from '../lib/timed';
import type { Unit, Workout } from '../lib/types';
import { fmtDate, plural, Sheet, useExercises, useSettings } from './common';
import { ExercisePicker } from './exercisePicker';

type Step = 'pick' | 'map' | 'exercises' | 'review' | 'done';
const NEW = '__new__';
const SKIP = '__skip__';

export function ImportWizard({ onClose, initialFile }: { onClose: () => void; initialFile?: File }) {
  const { all, byId } = useExercises();
  const settings = useSettings();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('pick');
  const [err, setErr] = useState('');
  const [fileName, setFileName] = useState('');
  const [table, setTable] = useState<Table | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [unit, setUnit] = useState<Unit>(settings.unit);
  const [dateOrder, setDateOrder] = useState<DateOrder>('auto');
  const [choices, setChoices] = useState<Map<string, string>>(new Map());
  const [picking, setPicking] = useState<string | null>(null);
  const [result, setResult] = useState<{ workouts: Workout[]; skippedRows: number; problems: string[]; dupes: Set<string>; times: { workouts: Workout[]; sets: number } } | null>(null);
  const [includeDupes, setIncludeDupes] = useState(false);
  const [summary, setSummary] = useState('');
  const [known, setKnown] = useState<string>('');
  const [source, setSource] = useState('');

  const pick = async (f?: File) => {
    setErr('');
    if (!f) return;
    try {
      const r = await readImportFile(f);
      if (r.isRepwellBackup) {
        setErr('This is a Repwell backup file. Use "Restore or import a file" under Backup instead.');
        return;
      }
      if (!r.table.headers.length || !r.table.rows.length) {
        setErr('That file has no rows to import.');
        return;
      }
      const format = detectFormat(r.table.headers);
      if (format === 'caliber-cardio') {
        setErr('This is the Caliber cardio file (runs and walks). Repwell tracks strength training, so it is not imported; Apple Health already keeps your cardio. Choose strength_workouts.csv instead.');
        return;
      }
      setFileName(r.innerName);
      setTable(r.table);
      const g = guessMapping(r.table.headers);
      if (format === 'caliber-strength') {
        // Caliber's Time column is seconds for timed sets, not the workout length.
        if (g.duration != null) g.seconds = g.duration;
        delete g.duration;
        setKnown('Caliber export recognised. The columns are already set; check the weight unit and continue.');
        setSource('caliber');
      } else {
        setKnown('');
        setSource(r.innerName);
      }
      setMapping(g);
      if (g.weightKg != null && g.weight == null) setUnit('kg');
      if (g.weightLb != null && g.weight == null) setUnit('lb');
      setStep('map');
    } catch (e) {
      setErr((e as Error).message || 'Could not read that file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  useEffect(() => {
    if (initialFile) void pick(initialFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const names = useMemo(() => (table ? distinctExerciseNames(table, mapping) : []), [table, mapping]);

  const goExercises = () => {
    const next = new Map<string, string>();
    for (const n of names) next.set(n, choices.get(n) ?? matchExercise(n, all)?.id ?? NEW);
    setChoices(next);
    setStep('exercises');
  };

  const goReview = async () => {
    // Exercises marked "new" get a placeholder id now; real custom exercises are created on import.
    const exerciseMap = new Map<string, string>();
    for (const [n, c] of choices) if (c !== SKIP) exerciseMap.set(n, c === NEW ? `new:${n}` : c);
    const r = buildWorkouts(table!, { mapping, unit, dateOrder, exerciseMap, sourceLabel: source || fileName });
    const existing = await db.workouts.toArray();
    setResult({ ...r, dupes: findDuplicates(r.workouts, existing), times: fillTimes(r.workouts, existing) });
    setStep('review');
  };

  const doImport = async () => {
    if (!result) return;
    await takeSnapshot(`Before importing ${fileName}`);
    const created = new Map<string, string>();
    for (const [n, c] of choices) if (c === NEW) created.set(`new:${n}`, newId());
    const toAdd = result.workouts
      .filter((w) => includeDupes || !result.dupes.has(w.id))
      .map((w) => ({ ...w, entries: w.entries.map((e) => ({ ...e, exerciseId: created.get(e.exerciseId) ?? e.exerciseId })) }));
    const usedNew = new Set(toAdd.flatMap((w) => w.entries.map((e) => e.exerciseId)));
    const customs = [...choices]
      .filter(([, c]) => c === NEW)
      .map(([n]) => ({ n, id: created.get(`new:${n}`)! }))
      .filter((x) => usedNew.has(x.id));
    await db.transaction('rw', [db.workouts, db.customExercises], async () => {
      for (const { n, id } of customs)
        await db.customExercises.put({
          id, name: n, category: 'strength', equipment: 'other', primaryMuscles: [], secondaryMuscles: [], instructions: [], images: [], source: 'custom',
          notes: `Created when importing ${fileName}. Set its muscles so it counts in muscle volume.`, createdAt: nowIso(), updatedAt: nowIso()
        });
      await db.workouts.bulkPut(toAdd);
    });
    setSummary(`Imported ${plural(toAdd.length, 'workout')}${customs.length ? ` and created ${plural(customs.length, 'custom exercise')}` : ''}. A restore point was saved first.`);
    setStep('done');
  };

  /** Adds the times of timed sets to workouts imported before the app kept them. */
  const addTimes = async () => {
    if (!result) return;
    await takeSnapshot(`Before adding set times from ${fileName}`);
    await db.workouts.bulkPut(result.times.workouts.map((w) => ({ ...w, updatedAt: nowIso() })));
    setSummary(`Added the time to ${plural(result.times.sets, 'set')} in ${plural(result.times.workouts.length, 'workout')}. A restore point was saved first.`);
    setStep('done');
  };

  const setField = (f: Field, v: string) => setMapping((m) => ({ ...m, [f]: v === '' ? undefined : Number(v) }));
  const preview = table?.rows.slice(0, 3) ?? [];
  const cell = (r: string[], f: Field) => (mapping[f] == null ? '' : r[mapping[f]!] ?? '');
  const canContinue = mapping.date != null && mapping.exercise != null && (mapping.reps != null || mapping.seconds != null || mapping.weight != null || mapping.weightKg != null || mapping.weightLb != null);

  return (
    <Sheet tall title="Import from another app" onClose={onClose}>
      {step === 'pick' && (
        <>
          <p>Bring in workout history exported from another app. CSV, TSV, flat JSON, or a ZIP holding one of those all work.</p>
          <p className="muted small">You will check which column is which before anything is saved. A restore point is saved first, and importing the same file twice does not duplicate workouts.</p>
          <button className="btn primary block" onClick={() => fileRef.current?.click()}>Choose file</button>
          <input ref={fileRef} type="file" hidden accept=".csv,.tsv,.txt,.json,.zip,text/csv,application/json,application/zip" onChange={(e) => pick(e.target.files?.[0])} />
          {err && <p className="warn small">{err}</p>}
        </>
      )}

      {step === 'map' && table && (
        <>
          <p className="small">{fileName}: {table.rows.length} rows, {table.headers.length} columns. Check each match below; the guesses come from the column names.</p>
          {known && <p className="small ok">{known}</p>}
          {(Object.keys(FIELD_LABELS) as Field[]).map((f) => (
            <label key={f} className="inline">
              <span>{FIELD_LABELS[f]}{f === 'date' || f === 'exercise' ? ' *' : ''}</span>
              <select value={mapping[f] ?? ''} onChange={(e) => setField(f, e.target.value)}>
                <option value="">Not in file</option>
                {table.headers.map((h, i) => (
                  <option key={i} value={i}>{h || `Column ${i + 1}`}</option>
                ))}
              </select>
            </label>
          ))}
          <label className="inline">
            Weights in the file are in
            <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
              <option value="lb">lb</option>
              <option value="kg">kg</option>
            </select>
          </label>
          <label className="inline">
            Dates like 03/04/2025 mean
            <select value={dateOrder} onChange={(e) => setDateOrder(e.target.value as DateOrder)}>
              <option value="auto">Work it out</option>
              <option value="mdy">Month first (US)</option>
              <option value="dmy">Day first</option>
            </select>
          </label>
          <h3>First rows</h3>
          {preview.map((r, i) => (
            <div key={i} className="card small">
              {cell(r, 'date')} · {cell(r, 'workout') || 'no workout name'} · {cell(r, 'exercise')} · {cell(r, 'weight') || cell(r, 'weightKg') || cell(r, 'weightLb') || '-'} x {cell(r, 'reps') || (cell(r, 'seconds') ? `${cell(r, 'seconds')} (time)` : '-')}
            </div>
          ))}
          <button className="btn primary block" disabled={!canContinue} onClick={goExercises}>Next: match exercises</button>
          {!canContinue && <p className="muted small">Date, exercise, and reps or weight need a column.</p>}
        </>
      )}

      {step === 'exercises' && (
        <>
          <p className="small">{names.length} exercise names found. Each is matched to a Repwell exercise where possible. Tap one to change it.</p>
          <ul className="list">
            {names.map((n) => {
              const c = choices.get(n)!;
              return (
                <li key={n} className="row static stack">
                  <div className="grow">
                    <div>{n}</div>
                    <div className={`small ${c === NEW ? 'warn' : 'muted'}`}>
                      {c === NEW ? 'New custom exercise' : c === SKIP ? 'Skipped' : `Matched to ${byId.get(c)?.name ?? c}`}
                    </div>
                  </div>
                  <select
                    aria-label={`Match for ${n}`}
                    value={c === NEW || c === SKIP ? c : 'match'}
                    onChange={(e) => {
                      if (e.target.value === 'pick') setPicking(n);
                      else setChoices((m) => new Map(m).set(n, e.target.value === 'match' ? matchExercise(n, all)?.id ?? NEW : e.target.value));
                    }}
                  >
                    {c !== NEW && c !== SKIP && <option value="match">Matched</option>}
                    <option value="pick">Choose...</option>
                    <option value={NEW}>Make custom</option>
                    <option value={SKIP}>Skip</option>
                  </select>
                </li>
              );
            })}
          </ul>
          <button className="btn primary block" onClick={goReview}>Next: review</button>
          <button className="btn block" onClick={() => setStep('map')}>Back</button>
        </>
      )}

      {step === 'review' && result && (
        <>
          {result.problems.map((p) => <p key={p} className="warn">{p}</p>)}
          {result.workouts.length > 0 && (
            <>
              <p>
                {result.workouts.length} workouts from {fmtDate(result.workouts[0].startedAt, { year: 'numeric', month: 'short', day: 'numeric' })} to{' '}
                {fmtDate(result.workouts[result.workouts.length - 1].startedAt, { year: 'numeric', month: 'short', day: 'numeric' })}.
              </p>
              {result.skippedRows > 0 && <p className="muted small">{result.skippedRows} rows were left out (no date, no exercise, skipped exercise, no weight, reps or time, or cardio with a distance).</p>}
              <div className="import-count">
                <div><strong>{result.workouts.length - result.dupes.size}</strong><span>new, will be added</span></div>
                <div><strong>{result.dupes.size}</strong><span>already here, skipped</span></div>
              </div>
              {result.dupes.size > 0 && (
                <>
                  <p className="muted small">Already here means the same workout from an earlier import, or one on the same day with the same name or mostly the same exercises.</p>
                  <label className="inline">
                    Import the skipped ones anyway
                    <input type="checkbox" checked={includeDupes} onChange={(e) => setIncludeDupes(e.target.checked)} />
                  </label>
                </>
              )}
              {result.times.sets > 0 && (
                <div className="card">
                  <p>
                    This file has the time for {plural(result.times.sets, 'timed set')} already in your history, which an earlier import left blank.
                  </p>
                  <button className="btn block" onClick={addTimes}>Add the missing times</button>
                </div>
              )}
              <h3>Sample</h3>
              {result.workouts.slice(-3).map((w) => (
                <div key={w.id} className="card small">
                  <strong>{w.name}</strong> · {fmtDate(w.startedAt)}
                  {w.entries.slice(0, 4).map((e) => (
                    <div key={e.id} className="muted">
                      {e.exerciseId.startsWith('new:') ? e.exerciseId.slice(4) : byId.get(e.exerciseId)?.name}: {e.sets.map((s) => (s.reps == null && !s.sec ? `${formatWeight(s.weightKg, settings.unit)} x -` : setText(s, settings.unit, { noUnit: true }))).join(', ')}
                    </div>
                  ))}
                </div>
              ))}
              <p className="muted small">Weights shown in {settings.unit}.</p>
              <button className="btn primary block" disabled={!includeDupes && result.workouts.length === result.dupes.size} onClick={doImport}>
                Import {includeDupes ? result.workouts.length : result.workouts.length - result.dupes.size} workouts
              </button>
            </>
          )}
          <button className="btn block" onClick={() => setStep('exercises')}>Back</button>
        </>
      )}

      {step === 'done' && (
        <>
          <p className="ok">{summary}</p>
          <button className="btn primary block" onClick={onClose}>Done</button>
        </>
      )}

      {picking && (
        <ExercisePicker
          single
          title={`Match "${picking}"`}
          onClose={() => setPicking(null)}
          onPick={([id]) => {
            setChoices((m) => new Map(m).set(picking, id));
            setPicking(null);
          }}
        />
      )}
    </Sheet>
  );
}
