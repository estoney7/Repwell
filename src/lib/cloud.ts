import { buildBackup, parseBackup, restoreBackup, type BackupFile } from './backup';
import { db } from './db';

/**
 * Automatic backup to a private GitHub repository through the GitHub REST API.
 * The access key lives in localStorage only, never in the database, so it is never
 * written into backup files.
 */
const KEY = 'repwell.cloud';
const PATH = 'repwell-backup.json';

export interface CloudConfig {
  repo: string; // owner/name
  token: string;
  lastAt?: string;
  lastHash?: string;
  lastError?: string;
  /** Set while a backup is being sent, so one cut off part way (app closed, no signal) is tried again next time. */
  pending?: boolean;
  /** The backup on GitHub holds much more than this phone, so it was left alone until you choose. */
  blocked?: boolean;
}

/** A new backup smaller than this share of the one on GitHub is not sent without asking. */
const SHRINK_LIMIT = 0.6;

export function getCloud(): CloudConfig | null {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return c?.repo && c?.token ? c : null;
  } catch {
    return null;
  }
}
export function setCloud(c: CloudConfig | null) {
  if (c) localStorage.setItem(KEY, JSON.stringify(c));
  else localStorage.removeItem(KEY);
  dispatchEvent(new Event('repwell-cloud'));
}
const patch = (p: Partial<CloudConfig>) => {
  const c = getCloud();
  if (c) setCloud({ ...c, ...p });
};

async function api(c: CloudConfig, method: string, body?: unknown) {
  const res = await fetch(`https://api.github.com/repos/${c.repo}/contents/${PATH}`, {
    method,
    headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store'
  });
  return res;
}

function explain(status: number) {
  if (status === 401) return 'GitHub did not accept the access key. It may have expired; make a new one.';
  if (status === 403 || status === 404) return 'The access key cannot reach the backup repository. Check it has Contents read and write on that repository.';
  return `GitHub answered with error ${status}. Try again later.`;
}

function toBase64(text: string) {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromBase64(b64: string) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

async function hash(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Checks the key and repository; returns an error message or null. */
export async function testCloud(c: CloudConfig): Promise<string | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${c.repo}`, { headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!res.ok) return explain(res.status);
    const r = await res.json();
    if (!r.private) return 'That repository is public. Use a private one so your data stays yours.';
    if (r.permissions && !r.permissions.push) return 'The access key can read but not write. Give it Contents read and write.';
    return null;
  } catch {
    return 'Could not reach GitHub. Check your connection.';
  }
}

type BackupResult = 'saved' | 'unchanged' | 'off' | 'error' | 'blocked';
let running: Promise<BackupResult> | null = null;

/**
 * Uploads a backup if anything changed since the last one. Safe to call often.
 * There is one file on GitHub, so a phone that has lost its data must not write over it:
 * when the new backup is far smaller than the one there, nothing is sent and `blocked` is
 * set. Only `overwrite`, from a button that says so, goes ahead.
 */
export function cloudBackup(force = false, overwrite = false): Promise<BackupResult> {
  running ??= (async () => {
    const c = getCloud();
    if (!c) return 'off' as const;
    if (c.blocked && !overwrite) return 'blocked' as const;
    try {
      const b = await buildBackup();
      const body = JSON.stringify(b.data);
      const h = await hash(body);
      if (!force && h === c.lastHash) return 'unchanged' as const;
      patch({ pending: true });
      const text = JSON.stringify(b, null, 1);
      const cur = await api(c, 'GET');
      if (!cur.ok && cur.status !== 404) throw new Error(explain(cur.status));
      const there = cur.ok ? await cur.json() : undefined;
      const sha = there?.sha;
      if (!overwrite && typeof there?.size === 'number' && new TextEncoder().encode(text).length < there.size * SHRINK_LIMIT) {
        patch({ pending: false, blocked: true, lastError: undefined });
        return 'blocked' as const;
      }
      const res = await api(c, 'PUT', {
        message: `Backup ${new Date().toISOString().slice(0, 16).replace('T', ' ')} (${b.counts.workouts} workouts)`,
        content: toBase64(text),
        sha
      });
      if (!res.ok) throw new Error(explain(res.status));
      patch({ lastAt: new Date().toISOString(), lastHash: h, lastError: undefined, pending: false, blocked: false });
      return 'saved' as const;
    } catch (e) {
      patch({ pending: false, lastError: e instanceof TypeError ? 'Could not reach GitHub. It will try again later.' : (e as Error).message });
      return 'error' as const;
    }
  })().finally(() => (running = null));
  return running;
}

/** Backs up once a day when the app opens, and right away when the last try failed or was cut off. */
export function cloudDaily() {
  const c = getCloud();
  if (!c || c.blocked) return;
  if (c.lastError || c.pending || !c.lastAt || Date.now() - new Date(c.lastAt).getTime() > 20 * 3600 * 1000) void cloudBackup();
}

export async function fetchCloudBackup(): Promise<BackupFile> {
  const b = await readCloud();
  if (!b) throw new Error('No backup has been saved to GitHub yet.');
  return b;
}

/** The backup on GitHub, or null when there is none yet. */
async function readCloud(): Promise<BackupFile | null> {
  const c = getCloud();
  if (!c) throw new Error('Automatic backup is not set up.');
  const res = await api(c, 'GET');
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(explain(res.status));
  const j = await res.json();
  let text: string;
  if (j.content) text = fromBase64(j.content);
  else {
    // Files over 1 MB come without content; read the blob instead.
    const blob = await fetch(`https://api.github.com/repos/${c.repo}/git/blobs/${j.sha}`, { headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!blob.ok) throw new Error(explain(blob.status));
    text = fromBase64((await blob.json()).content);
  }
  return parseBackup(text);
}

export async function restoreFromCloud(mode: 'merge' | 'replace') {
  const r = await restoreBackup(await fetchCloudBackup(), mode);
  if (getCloud()?.blocked) patch({ blocked: false });
  return r;
}

export interface CloudContents {
  exportedAt: string;
  workouts: number;
  /** Finished workouts in the backup that are not on this phone. */
  missingHere: number;
}

/**
 * Connects this phone. If GitHub already holds workouts that are not on this phone (a new
 * phone, or the app was removed and added again), nothing is sent: the backup is marked
 * blocked and the caller offers to restore it first. Otherwise the first backup goes up.
 */
export async function connectCloud(c: CloudConfig): Promise<BackupResult> {
  setCloud({ ...c, blocked: true });
  let there: CloudContents | null;
  try {
    there = await peekCloudBackup();
  } catch (e) {
    // Something is there but could not be read: leave it alone and say why.
    patch({ lastError: e instanceof TypeError ? 'Could not reach GitHub. Try again later.' : (e as Error).message });
    return 'blocked';
  }
  if (there?.missingHere) return 'blocked';
  patch({ blocked: false });
  return cloudBackup(true);
}

/** What the backup on GitHub holds, or null when there is none yet. */
export async function peekCloudBackup(): Promise<CloudContents | null> {
  const b = await readCloud();
  if (!b) return null;
  const here = new Set(await db.workouts.toCollection().primaryKeys());
  const done = b.data.workouts.filter((w) => w.endedAt);
  return { exportedAt: b.exportedAt, workouts: done.length, missingHere: done.filter((w) => !here.has(w.id)).length };
}

/** The GitHub user name the key belongs to, to suggest the repository. */
export async function keyOwner(token: string): Promise<string | null> {
  try {
    const res = await fetch('https://api.github.com/user', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
    return res.ok ? (await res.json()).login : null;
  } catch {
    return null;
  }
}
