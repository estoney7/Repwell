import { ProfileForm } from './strength';
import { saveBackupNow, UnlockProgram } from './unlock';
import { CloudSection } from './cloud';
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, saveSettings } from '../lib/db';
import { backupFileName, buildBackup, parseBackup, restoreBackup, workoutsToCsv, BackupError, type BackupFile } from '../lib/backup';
import { epley1RM, formatClock, formatWeight, platesPerSide } from '../lib/calc';
import type { Background, Unit } from '../lib/types';
import { ImportWizard } from './importer';
import { HealthSection } from './health';
import { GymsSection, platesInUnit, useActiveGym } from './gyms';
import { exerciseName, fmtDate, fmtTime, NumberBox, Sheet, shareOrDownload, useExercises, useSettings } from './common';

export function SettingsScreen() {
  const s = useSettings();
  const [tool, setTool] = useState<null | 'plates' | '1rm'>(null);
  return (
    <section>
      <header className="screen-head">
        <h1>Settings</h1>
      </header>

      <h3>Units and timer</h3>
      <div className="card form">
        <label className="inline">
          Weight unit
          <select value={s.unit} onChange={(e) => saveSettings({ unit: e.target.value as Unit, weightStep: e.target.value === 'kg' ? 2.5 : 5 })}>
            <option value="lb">Pounds (lb)</option>
            <option value="kg">Kilograms (kg)</option>
          </select>
        </label>
        <label className="inline">
          Background
          <select value={bgValue(s.background)} onChange={(e) => saveSettings({ background: e.target.value as Background })}>
            <option value="glow">Glow</option>
            <option value="grid">Grid</option>
            <option value="knurl">Knurling</option>
            <option value="plain">Plain</option>
          </select>
        </label>
        <label className="inline">
          Default rest
          <select value={s.defaultRestSec} onChange={(e) => saveSettings({ defaultRestSec: Number(e.target.value) })}>
            {[30, 45, 60, 75, 90, 120, 150, 180, 240, 300].map((x) => (
              <option key={x} value={x}>{formatClock(x)}</option>
            ))}
          </select>
        </label>
        <label className="inline">
          Sound when rest ends
          <input type="checkbox" checked={s.timerSound} onChange={(e) => saveSettings({ timerSound: e.target.checked })} />
        </label>
        <label className="inline">
          Keep screen on during workouts
          <input type="checkbox" checked={s.keepAwake} onChange={(e) => saveSettings({ keepAwake: e.target.checked })} />
        </label>
        <p className="muted small">Changing units only changes what you see. Everything is stored in kilograms, so nothing is lost by switching.</p>
      </div>

      <GymsSection />

      <HealthSection />

      <BackupSection />

      <h3>Strength profile</h3>
      <ProfileForm />
      <h3>Tools</h3>
      <div className="card">
        <button className="btn block" onClick={() => setTool('plates')}>Plate calculator</button>
        <button className="btn block" onClick={() => setTool('1rm')}>One rep max calculator</button>
      </div>
      {tool === 'plates' && <PlateCalc onClose={() => setTool(null)} />}
      {tool === '1rm' && <OneRmCalc onClose={() => setTool(null)} />}

      <h3>About</h3>
      <div className="card">
        <ScreenCheck />
        <p className="small">Repwell version {__APP_VERSION__}, built {new Date(__BUILD_TIME__).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Your data is stored only on this device, in this browser. Save backup files regularly.</p>
        <p className="small muted">
          Exercise descriptions and photos come from the Free Exercise DB (github.com/yuhonas/free-exercise-db), released into the public domain. Estimated 1RM uses the Epley formula.
        </p>
      </div>
    </section>
  );
}

function BackupSection() {
  const s = useSettings();
  const { byId } = useExercises();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<BackupFile | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [showSnaps, setShowSnaps] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFile, setImportFile] = useState<File | undefined>();
  const counts = useLiveQuery(async () => ({ w: await db.workouts.count(), t: await db.templates.count(), e: await db.customExercises.count() }), []);
  const snaps = useLiveQuery(() => db.snapshots.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {});
  }, []);

  const save = async () => {
    const b = await saveBackupNow();
    if (!b) return;
    setMsg(`Backup made with ${b.counts.workouts} workouts, ${b.counts.templates} templates and ${b.counts.customExercises} custom exercises.`);
  };

  const pick = async (f: File | undefined) => {
    setErr('');
    setMsg('');
    if (!f) return;
    try {
      const text = /\.zip$/i.test(f.name) ? '' : await f.text();
      if (!/"repwell-backup"/.test(text.slice(0, 400))) {
        // Not a Repwell backup: treat it as history from another app.
        setImportFile(f);
        setImporting(true);
        return;
      }
      setPending(parseBackup(text));
    } catch (e) {
      setErr(e instanceof BackupError ? e.message : 'Could not read that file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const restore = async (mode: 'merge' | 'replace') => {
    if (!pending) return;
    const r = await restoreBackup(pending, mode);
    setPending(null);
    setMsg(`Done. ${r.added} added, ${r.updated} updated, ${r.unchanged} already up to date. A restore point was saved first.`);
    if (mode === 'replace') location.reload();
  };

  const csv = async () => {
    const ws = await db.workouts.filter((w) => w.endedAt != null).toArray();
    await shareOrDownload(`repwell-sets-${new Date().toISOString().slice(0, 10)}.csv`, workoutsToCsv(ws, (id) => exerciseName(byId, id)), 'text/csv');
  };

  return (
    <>
      <h3>Programs</h3>
      <div className="card">
        <p className="small muted">Have an unlock code for a program? Type it here to add the program to this phone.</p>
        <UnlockProgram compact />
      </div>
      <h3>Automatic backup</h3>
      <CloudSection />
      <h3>Backup</h3>
      <div className="card">
        <p className="small">
          On this device: {counts?.w ?? 0} workouts, {counts?.t ?? 0} templates, {counts?.e ?? 0} custom exercises.
          {s.lastBackupAt ? ` Last backup file ${fmtDate(s.lastBackupAt)}.` : ' No backup file saved yet.'}
        </p>
        <p className="small warn">
          Your data lives inside the home screen app. Deleting the Repwell icon from your home screen erases it, and Safari keeps a separate copy. Save a backup file before removing the icon.
        </p>
        <button className="btn primary block" onClick={save}>Save backup file</button>
        <p className="muted small">On iPhone choose Save to Files, then iCloud Drive. Keep a few of these.</p>
        <button className="btn block" onClick={() => fileRef.current?.click()}>Restore a backup or import history</button>
        <input ref={fileRef} type="file" hidden onChange={(e) => pick(e.target.files?.[0])} />
        <button className="btn block" onClick={() => setImporting(true)}>Import from Caliber, Strong or Hevy</button>
        <button className="btn block" onClick={csv}>Export all sets as CSV</button>
        <button className="btn block" onClick={() => setShowSnaps(true)}>Restore points ({snaps.length})</button>
        {persisted === false && (
          <button className="link small" onClick={async () => setPersisted(await navigator.storage.persist())}>
            Ask the browser to keep this data permanently
          </button>
        )}
        {msg && <p className="ok small">{msg}</p>}
        {err && <p className="warn small">{err}</p>}
      </div>

      {importing && <ImportWizard initialFile={importFile} onClose={() => { setImporting(false); setImportFile(undefined); }} />}
      {pending && (
        <Sheet title="Restore backup" onClose={() => setPending(null)}>
          <p>
            File from {pending.exportedAt ? fmtDate(pending.exportedAt, { year: 'numeric', month: 'short', day: 'numeric' }) : 'an unknown date'}: {pending.counts.workouts} workouts,{' '}
            {pending.counts.templates} templates, {pending.counts.customExercises} custom exercises.
          </p>
          <button className="btn primary block" onClick={() => restore('merge')}>Add to what is here</button>
          <p className="muted small">Keeps everything on this phone and adds what is new. Where the same item exists in both, the newer one wins.</p>
          <button className="btn block danger-text" onClick={() => restore('replace')}>Replace everything with this file</button>
          <p className="muted small">A restore point is saved first either way, so you can undo.</p>
        </Sheet>
      )}

      {showSnaps && (
        <Sheet title="Restore points" onClose={() => setShowSnaps(false)}>
          <p className="muted small">Saved automatically on this device after each workout and before every import. The last 15 are kept. These are not a substitute for backup files.</p>
          <ul className="list">
            {snaps.map((sn) => (
              <li key={sn.id} className="row static">
                <div className="grow">
                  <div>{fmtDate(sn.createdAt)}, {fmtTime(sn.createdAt)}</div>
                  <div className="muted small">{sn.reason}</div>
                </div>
                <button className="btn small" onClick={() => { setPending(parseBackup(sn.json)); setShowSnaps(false); }}>Use</button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </>
  );
}

function PlateCalc({ onClose }: { onClose: () => void }) {
  const { unit } = useSettings();
  const gym = useActiveGym();
  const [target, setTarget] = useState<number | null>(unit === 'kg' ? 100 : 225);
  const [barOverride, setBar] = useState<number | null | undefined>(undefined);
  const bar = barOverride !== undefined ? barOverride : gym ? Number(formatWeight(gym.barKg, unit)) : unit === 'kg' ? 20 : 45;
  const plates = platesInUnit(gym, unit);
  const r = platesPerSide(target ?? 0, bar ?? 0, plates);
  return (
    <Sheet title="Plate calculator" onClose={onClose}>
      <div className="two">
        <label>Target ({unit})<NumberBox label="Target" value={target} onChange={setTarget} /></label>
        <label>Bar ({unit})<NumberBox label="Bar" value={bar} onChange={setBar} /></label>
      </div>
      <p className="big-text">{r.plates.length ? r.plates.join(' + ') : 'Just the bar'}</p>
      <p className="muted">on each side</p>
      {r.remainder > 0 && <p className="warn small">{r.remainder} {unit} cannot be made with the plates available.</p>}
      <p className="muted small">Plates: {plates.join(', ')} {unit}{gym ? ` (${gym.name})` : ' (standard set; add a gym in Settings to change)'}.</p>
    </Sheet>
  );
}

function OneRmCalc({ onClose }: { onClose: () => void }) {
  const { unit } = useSettings();
  const [w, setW] = useState<number | null>(null);
  const [reps, setReps] = useState<number | null>(5);
  const e = epley1RM(w, reps);
  return (
    <Sheet title="One rep max" onClose={onClose}>
      <div className="two">
        <label>Weight ({unit})<NumberBox label="Weight" value={w} onChange={setW} /></label>
        <label>Reps<NumberBox label="Reps" value={reps} onChange={setReps} /></label>
      </div>
      {e != null && (
        <>
          <p className="big-text">{Math.round(e)} {unit}</p>
          <table className="pct">
            <tbody>
              {[95, 90, 85, 80, 75, 70, 65].map((p) => (
                <tr key={p}><td>{p}%</td><td>{Math.round((e * p) / 100)} {unit}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p className="muted small">Epley formula: weight x (1 + reps / 30). Less reliable above about 12 reps.</p>
    </Sheet>
  );
}

/** Measurements to send when the layout looks wrong on a particular phone. */
function ScreenCheck() {
  const [info, setInfo] = useState<string | null>(null);
  const measure = () => {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    const tabs = document.querySelector('.tabs')?.getBoundingClientRect();
    const lines = [
      `version: ${__APP_VERSION__} (${__BUILD_TIME__.slice(0, 16)})`,
      `standalone: ${matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true}`,
      `screen: ${screen.width} x ${screen.height}`,
      `window: ${innerWidth} x ${innerHeight}`,
      `visual viewport: ${Math.round(visualViewport?.width ?? 0)} x ${Math.round(visualViewport?.height ?? 0)}, top ${Math.round(visualViewport?.offsetTop ?? 0)}`,
      `safe area top ${cs.paddingTop}, bottom ${cs.paddingBottom}`,
      `tab bar: top ${Math.round(tabs?.top ?? 0)}, bottom ${Math.round(tabs?.bottom ?? 0)}, height ${Math.round(tabs?.height ?? 0)}`,
      `browser: ${navigator.userAgent.replace(/^.*?OS ([\d_]+).*$/, 'iOS $1')}`
    ];
    probe.remove();
    setInfo(lines.join('\n'));
  };
  return (
    <>
      <button className="link small" onClick={measure}>Screen check</button>
      {info && <pre className="diag small">{info}</pre>}
    </>
  );
}

/** Older saves may hold a style that was removed; show those as Glow. */
export function bgValue(b: string | undefined): Background {
  return b === 'grid' || b === 'knurl' || b === 'plain' ? b : 'glow';
}
