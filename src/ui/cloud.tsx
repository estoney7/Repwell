import { useEffect, useState } from 'react';
import { cloudBackup, getCloud, keyOwner, restoreFromCloud, setCloud, testCloud, type CloudConfig } from '../lib/cloud';
import { fmtDate, fmtTime, plural } from './common';

export const KEY_LINK =
  'https://github.com/settings/personal-access-tokens/new?name=Repwell+backup&description=Lets+the+Repwell+app+save+backups+to+one+private+repository&expires_in=none&contents=write';

export function useCloud() {
  const [c, setC] = useState<CloudConfig | null>(getCloud);
  useEffect(() => {
    const on = () => setC(getCloud());
    addEventListener('repwell-cloud', on);
    addEventListener('storage', on);
    return () => {
      removeEventListener('repwell-cloud', on);
      removeEventListener('storage', on);
    };
  }, []);
  return c;
}

export function CloudSection() {
  const c = useCloud();
  const [token, setToken] = useState('');
  const [repo, setRepo] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [confirmRestore, setConfirmRestore] = useState(false);

  const connect = async () => {
    setBusy(true);
    setMsg('');
    const t = token.trim();
    let r = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
    if (!r) {
      const owner = await keyOwner(t);
      r = owner ? `${owner}/repwell-backups` : '';
    }
    if (!r.includes('/')) {
      setMsg('Type the repository as name/repwell-backups.');
      setBusy(false);
      return;
    }
    const cfg = { repo: r, token: t };
    const err = await testCloud(cfg);
    if (err) setMsg(err);
    else {
      setCloud(cfg);
      setToken('');
      const res = await cloudBackup(true);
      setMsg(res === 'saved' ? 'Connected. First backup saved to GitHub.' : getCloud()?.lastError ?? 'Connected.');
    }
    setBusy(false);
  };

  if (!c) {
    return (
      <div className="card form">
        <p className="small">Saves a backup to your own private GitHub repository after every workout and once a day, with nothing to tap. One time setup:</p>
        <ol className="plain small steps">
          <li>
            <a className="link" href={KEY_LINK} target="_blank" rel="noreferrer">Open GitHub to make an access key</a>. Most of the form is filled in for you.
          </li>
          <li>Under Repository access, choose Only select repositories, then pick repwell-backups.</li>
          <li>Tap Generate token, copy it, and paste it below.</li>
        </ol>
        <input type="text" aria-label="Access key" placeholder="Paste the access key (github_pat_...)" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} />
        <details className="small">
          <summary className="muted">Different repository name?</summary>
          <input type="text" aria-label="Repository" placeholder="name/repwell-backups" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={repo} onChange={(e) => setRepo(e.target.value)} />
        </details>
        <button className="btn primary block" disabled={busy || token.trim().length < 20} onClick={connect}>
          {busy ? 'Checking' : 'Connect'}
        </button>
        {msg && <p className="small warn">{msg}</p>}
        <p className="muted small">The key stays on this phone and is never put in backup files.</p>
      </div>
    );
  }

  return (
    <div className="card form">
      <p className="small">
        <span className={c.lastError ? 'warn' : 'ok'}>{c.lastError ? 'Last try failed. ' : 'On. '}</span>
        Saving to {c.repo}.
        {c.lastAt ? ` Last backup ${fmtDate(c.lastAt)}, ${fmtTime(c.lastAt)}.` : ' No backup yet.'}
      </p>
      {c.lastError && <p className="small warn">{c.lastError}</p>}
      <button
        className="btn block"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const r = await cloudBackup(true);
          setMsg(r === 'saved' ? 'Backup saved to GitHub.' : getCloud()?.lastError ?? '');
          setBusy(false);
        }}
      >
        {busy ? 'Working' : 'Back up now'}
      </button>
      {confirmRestore ? (
        <div className="two">
          <button
            className="btn"
            onClick={async () => {
              setBusy(true);
              try {
                const r = await restoreFromCloud('merge');
                setMsg(`Restored. ${plural(r.added, 'item')} added, ${r.updated} updated.`);
              } catch (e) {
                setMsg((e as Error).message);
              }
              setConfirmRestore(false);
              setBusy(false);
            }}
          >
            Add to what is here
          </button>
          <button className="btn" onClick={() => setConfirmRestore(false)}>Cancel</button>
        </div>
      ) : (
        <button className="btn block" disabled={busy} onClick={() => setConfirmRestore(true)}>Restore from GitHub</button>
      )}
      {msg && <p className="small muted">{msg}</p>}
      <button className="link muted small" onClick={() => setCloud(null)}>Turn off automatic backup</button>
    </div>
  );
}
