import { useUpdateReady } from '../lib/update';
import { photoStatus, savePhotos, type PhotoStatus } from '../lib/photos';
import { ProfileForm } from './strength';
import { saveBackupNow, UnlockProgram } from './unlock';
import { CloudSection } from './cloud';
import { useEffect, useRef, useState } from 'react';
import { disablePush, enablePush, PUSH_URL, pushState, testPush } from '../lib/push';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, saveSettings } from '../lib/db';
import { bodyEntries, bodyToCsv, localDay } from '../lib/body';
import { backupFileName, buildBackup, parseBackup, restoreBackup, workoutsToCsv, BackupError, type BackupFile } from '../lib/backup';
import { epley1RM, formatClock, formatWeight, platesPerSide } from '../lib/calc';
import type { Background, Unit } from '../lib/types';
import { ACCENTS, THEMES, accentOf } from '../lib/theme';
import { ImportWizard } from './importer';
import { HealthSection } from './health';
import { GymsSection } from './gyms';
import { BagSection } from './bag';
import { OneRmCalc, PlateCalc } from './tools';
import { exerciseName, fmtDate, fmtTime, Icon, NumberBox, Sheet, shareOrDownload, useExercises, useSettings } from './common';

/** The backgrounds, in the order shown. The ones marked `moves` are animated. */
const BACKGROUNDS: { id: Background; label: string; moves?: boolean }[] = [
  { id: 'glow', label: 'Glow' },
  { id: 'grid', label: 'Grid' },
  { id: 'knurl', label: 'Knurling' },
  { id: 'tread', label: 'Tread plate' },
  { id: 'rubber', label: 'Rubber floor' },
  { id: 'chalk', label: 'Chalk' },
  { id: 'aurora', label: 'Aurora', moves: true },
  { id: 'carbon', label: 'Carbon fibre' },
  { id: 'brushed', label: 'Brushed steel' },
  { id: 'neon', label: 'Neon' },
  { id: 'lights', label: 'Gym lights' },
  { id: 'dust', label: 'Chalk dust', moves: true },
  { id: 'smoke', label: 'Smoke', moves: true },
  { id: 'concrete', label: 'Concrete' },
  { id: 'brick', label: 'Garage brick' },
  { id: 'hex', label: 'Hex floor' },
  { id: 'cage', label: 'Cage' },
  { id: 'retro', label: 'Retro grid', moves: true },
  { id: 'spot', label: 'Spotlights', moves: true },
  { id: 'embers', label: 'Embers', moves: true },
  { id: 'pulse', label: 'Heartbeat', moves: true },
  { id: 'lava', label: 'Lava lamp', moves: true },
  { id: 'rain', label: 'Rain', moves: true },
  { id: 'radar', label: 'Radar', moves: true },
  { id: 'waves', label: 'Waves', moves: true },
  { id: 'beat', label: 'Beat', moves: true },
  { id: 'plain', label: 'Plain' }
];

/** Small still previews of every background, side by side. Opens at the one in use. */
function BackgroundPicker({ value }: { value: Background }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current, on = el?.querySelector<HTMLElement>('.on');
    if (el && on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, []);
  return (
    <div className="accent-pick">
      <span>Background</span>
      <div className="bg-gallery" role="radiogroup" aria-label="Background" ref={row}>
        {BACKGROUNDS.map((b) => (
          <button
            key={b.id}
            role="radio"
            aria-checked={value === b.id}
            aria-label={b.moves ? `${b.label}, moves` : b.label}
            className={value === b.id ? 'on' : ''}
            onClick={() => void saveSettings({ background: b.id })}
          >
            <span className="bg-thumb">
              <span className="bg-thumb-in"><span className={`bg-art bg-${b.id}`} /></span>
              {b.moves && <span className="bg-moves"><Icon name="play" size={9} /></span>}
            </span>
            {b.label}
          </button>
        ))}
      </div>
      <span className="muted small bg-key"><span className="bg-moves"><Icon name="play" size={9} /></span> means it moves.</span>
    </div>
  );
}

export function SettingsScreen() {
  const updateReady = useUpdateReady();
  const s = useSettings();
  const [tool, setTool] = useState<null | 'plates' | '1rm'>(null);
  return (
    <section>
      <header className="screen-head">
        <h1>Settings</h1>
      </header>

      <h3>Look</h3>
      <div className="card form">
        <div className="accent-pick">
          <span>Theme</span>
          <div className="mini-seg theme-seg" role="radiogroup" aria-label="Theme">
            {THEMES.map((t) => (
              <button key={t.id} role="radio" aria-checked={(s.theme ?? 'dark') === t.id} className={(s.theme ?? 'dark') === t.id ? 'on' : ''} onClick={() => saveSettings({ theme: t.id })}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="accent-pick">
          <span>Colour</span>
          <div className="swatches" role="radiogroup" aria-label="Colour">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                role="radio"
                aria-checked={accentOf(s.accent).id === a.id}
                aria-label={a.label}
                className={`swatch ${accentOf(s.accent).id === a.id ? 'on' : ''}`}
                style={{ background: a.hex }}
                onClick={() => saveSettings({ accent: a.id })}
              />
            ))}
          </div>
          <span className="muted small">{accentOf(s.accent).label}. The home screen icon stays green; iPhone does not let web apps change it.</span>
        </div>
        <BackgroundPicker value={bgValue(s.background)} />
      </div>

      <h3>Workouts</h3>
      <div className="card form">
        <label className="inline">
          Weight unit
          <select value={s.unit} onChange={(e) => saveSettings({ unit: e.target.value as Unit, weightStep: e.target.value === 'kg' ? 2.5 : 5 })}>
            <option value="lb">Pounds (lb)</option>
            <option value="kg">Kilograms (kg)</option>
          </select>
        </label>
        <label className="inline">
          Share card after a workout
          <input type="checkbox" checked={s.shareCard !== false} onChange={(e) => saveSettings({ shareCard: e.target.checked })} />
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
        {PUSH_URL && <RestAlerts />}
        <label className="inline">
          Keep screen on during workouts
          <input type="checkbox" checked={s.keepAwake} onChange={(e) => saveSettings({ keepAwake: e.target.checked })} />
        </label>
        <label className="inline">
          Fold up finished exercises
          <input type="checkbox" checked={s.collapseDone !== false} onChange={(e) => saveSettings({ collapseDone: e.target.checked })} />
        </label>
        <p className="muted small">Changing units only changes what you see. Everything is stored in kilograms, so nothing is lost by switching.</p>
      </div>

      <BagSection />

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
        {updateReady && (
          <button className="btn block" onClick={() => location.reload()}>New version ready: switch to it now</button>
        )}
        <p className="small">Repwell version {__APP_VERSION__}, built {new Date(__BUILD_TIME__).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/\.$/, '')}. Your data is stored only on this device, in this browser. Save backup files regularly.</p>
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
  // Only the count here; the copies themselves are read when the list is opened.
  const snapCount = useLiveQuery(() => db.snapshots.count(), []) ?? 0;
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {});
  }, []);

  const save = async () => {
    const b = await saveBackupNow();
    if (!b) return;
    setMsg(`Backup made with ${b.counts.workouts} workouts, ${b.counts.templates} templates and ${b.counts.customExercises} custom exercises${b.counts.body ? `, plus ${b.counts.body} body log entries` : ''}.`);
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
    setMsg(`Done. ${r.added} added, ${r.updated} updated, ${r.unchanged} already up to date.${r.settings ? ' Settings came back too.' : ''} A restore point was saved first.`);
    if (mode === 'replace') location.reload();
  };

  const csv = async () => {
    const ws = (await db.workouts.toArray()).filter((w) => w.endedAt != null);
    await shareOrDownload(`repwell-sets-${localDay()}.csv`, workoutsToCsv(ws, (id) => exerciseName(byId, id)), 'text/csv');
  };

  const bodyCsv = async () => {
    await shareOrDownload(`repwell-body-${localDay()}.csv`, bodyToCsv(await bodyEntries()), 'text/csv');
  };

  return (
    <>
      <h3>Programs</h3>
      <div className="card">
        <p className="small muted">Have an unlock code for a program? Type it here to add the program to this phone.</p>
        <UnlockProgram compact />
        <PhotosRow />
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
        <button className="btn block" onClick={bodyCsv}>Export body log as CSV</button>
        <button className="btn block" onClick={() => setShowSnaps(true)}>Restore points ({snapCount})</button>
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
            {pending.counts.templates} templates, {pending.counts.customExercises} custom exercises{pending.counts.body ? `, ${pending.counts.body} body log entries` : ''}.
          </p>
          <button className="btn primary block" onClick={() => restore('merge')}>Add to what is here</button>
          <p className="muted small">Keeps everything on this phone and adds what is new. Where the same item exists in both, the newer one wins.</p>
          <button className="btn block danger-text" onClick={() => restore('replace')}>Replace everything with this file</button>
          <p className="muted small">A restore point is saved first either way, so you can undo.</p>
        </Sheet>
      )}

      {showSnaps && (
        <Sheet title="Restore points" onClose={() => setShowSnaps(false)}>
          <p className="muted small">Saved automatically on this device after each workout and before every import. The newest 10 are kept, then one a week back to about 4 months; older ones are removed. They live inside the app, so also save a backup file now and then.</p>
          <SnapList onUse={(json) => { setPending(parseBackup(json)); setShowSnaps(false); }} />
        </Sheet>
      )}
    </>
  );
}

/** Whether the photos of the exercises in your templates are on the phone for a gym with no signal. */
function PhotosRow() {
  const [st, setSt] = useState<PhotoStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => void photoStatus().then(setSt).catch(() => undefined), []);
  if (!st?.total) return null;
  const left = st.total - st.saved;
  const go = async () => {
    setBusy(true);
    setNote('');
    try {
      const done = await savePhotos(setSt);
      // A download already under way in the background reports only at the end.
      setSt(done);
      if (done && done.saved < done.total) setNote('Some photos could not be downloaded. Try again when the signal is better.');
    } catch {
      setNote('The photos could not be saved on this phone.');
    }
    setBusy(false);
  };
  return (
    <div className="photos-row">
      <p className="small">
        {left ? `${st.saved} of ${st.total}` : `All ${st.total}`} exercise photos for your templates are on this phone{left ? '. The rest download by themselves when the app is open and online.' : ', so they show with no signal.'}
      </p>
      {left > 0 && <button className="btn block" disabled={busy} onClick={go}>{busy ? `Saving, ${st.saved} of ${st.total}` : 'Save the photos now'}</button>}
      {note && <p className="warn small">{note}</p>}
    </div>
  );
}

function SnapList({ onUse }: { onUse: (json: string) => void }) {
  const snaps = useLiveQuery(() => db.snapshots.orderBy('createdAt').reverse().toArray(), []) ?? [];
  return (
          <ul className="list">
            {snaps.map((sn) => (
              <li key={sn.id} className="row static">
                <div className="grow">
                  <div>{fmtDate(sn.createdAt)}, {fmtTime(sn.createdAt)}</div>
                  <div className="muted small">{sn.reason}</div>
                </div>
                <button className="btn small" onClick={() => onUse(sn.json)}>Use</button>
              </li>
            ))}
          </ul>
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
  return BACKGROUNDS.find((x) => x.id === b)?.id ?? 'glow';
}

/** Rest alerts that arrive with the screen locked, through the push server. */
function RestAlerts() {
  const [on, setOn] = useState(() => !!pushState());
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <label className="inline">
        Rest alerts with the screen locked
        <input
          type="checkbox"
          checked={on}
          disabled={busy}
          onChange={async (e) => {
            setBusy(true);
            setMsg('');
            if (e.target.checked) {
              const err = await enablePush().catch((x) => String(x));
              setOn(!err);
              setMsg(err ?? 'On. You will get a notification when each rest ends, even with the phone locked.');
            } else {
              await disablePush();
              setOn(false);
            }
            setBusy(false);
          }}
        />
      </label>
      {msg && <p className="muted small">{msg}</p>}
      {on && (
        <button className="btn block" disabled={busy} onClick={async () => setMsg((await testPush()) ? 'Test sent. A notification should show in a few seconds.' : 'The test did not go through. Check your connection and try again.')}>
          Send a test alert
        </button>
      )}
      {!on && !msg && <p className="muted small">Sends a notification when rest ends, even when the phone is locked. Needs a connection at the gym. Only a random device code and the end time leave your phone.</p>}
    </>
  );
}
