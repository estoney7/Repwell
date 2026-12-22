import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSettings, saveSettings } from '../lib/db';
import { backupFileName, buildBackup, parseBackup, restoreBackup } from '../lib/backup';
import { LOCKED_PROGRAMS, unlock, type LockedFile } from '../lib/unlock';
import { plural, shareOrDownload } from './common';
import { useCloud } from './cloud';

/** Type the unlock code once; the program is decrypted on this phone and added. */
export function UnlockProgram({ compact = false }: { compact?: boolean }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState(false);
  const go = async () => {
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch(LOCKED_PROGRAMS[0]);
      if (!res.ok) throw new Error('Could not load the locked program. Check your connection and try again.');
      const text = await unlock((await res.json()) as LockedFile, code);
      const r = await restoreBackup(parseBackup(text), 'merge');
      setOk(true);
      setMsg(r.added ? `Unlocked. ${plural(r.added, 'item')} added.` : 'Unlocked. It was already here, so nothing changed.');
      setCode('');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={`unlock ${compact ? 'compact' : ''}`}>
      <div className="unlock-row">
        <input
          type="text"
          aria-label="Unlock code"
          placeholder="Unlock code"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && code.trim() && void go()}
        />
        <button className="btn primary" disabled={busy || !code.trim()} onClick={go}>
          {busy ? 'Unlocking' : 'Unlock'}
        </button>
      </div>
      {msg && <p className={`small ${ok ? 'ok' : 'warn'}`}>{msg}</p>}
    </div>
  );
}

/** Builds a backup file and opens the share sheet. Records the date only if it was saved. */
export async function saveBackupNow() {
  const b = await buildBackup();
  const saved = await shareOrDownload(backupFileName(), JSON.stringify(b, null, 1));
  if (saved) await saveSettings({ lastBackupAt: new Date().toISOString() });
  return saved ? b : null;
}

/** Shown when there is data and no backup file in the last 7 days, or when the GitHub backup is waiting for a choice. */
export function BackupReminder({ className = 'panel' }: { className?: string }) {
  const s = useLiveQuery(() => getSettings(), []);
  const count = useLiveQuery(() => db.workouts.count(), []);
  const [done, setDone] = useState(false);
  const cloud = useCloud();
  if (cloud?.blocked)
    return (
      <div className={`${className} backup-nudge`}>
        <div className="grow">
          <div className="trow-name">Automatic backup is paused</div>
          <div className="muted small">The backup on GitHub holds more than this phone. Choose what to do in Settings.</div>
        </div>
        <a className="btn small primary" href="#settings">Open</a>
      </div>
    );
  if (!s || !count || done) return null;
  if (cloud && !cloud.lastError && cloud.lastAt && Date.now() - new Date(cloud.lastAt).getTime() < 7 * 86400000) return null;
  const days = s.lastBackupAt ? (Date.now() - new Date(s.lastBackupAt).getTime()) / 86400000 : Infinity;
  if (days < 7) return null;
  return (
    <div className={`${className} backup-nudge`}>
      <div className="grow">
        <div className="trow-name">Save a backup</div>
        <div className="muted small">{s.lastBackupAt ? `Last one ${Math.floor(days)} days ago.` : 'None saved yet.'} Choose Save to Files, then iCloud Drive.</div>
      </div>
      <button className="btn small primary" onClick={async () => (await saveBackupNow()) && setDone(true)}>Save</button>
    </div>
  );
}
