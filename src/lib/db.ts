import Dexie, { type Table } from 'dexie';
import type { Exercise, GymProfile, Settings, Template, Workout } from './types';
import type { BodyEntry } from './body';
import { DEFAULT_SETTINGS } from './types';

export interface Snapshot {
  id?: number;
  createdAt: string;
  reason: string;
  json: string;
}

/**
 * Local database on the device (IndexedDB). Schema changes must add a new
 * version() block below, never edit an old one, so existing data upgrades safely.
 */
export class RepwellDB extends Dexie {
  customExercises!: Table<Exercise, string>;
  templates!: Table<Template, string>;
  workouts!: Table<Workout, string>;
  settings!: Table<Settings, string>;
  snapshots!: Table<Snapshot, number>;
  gyms!: Table<GymProfile, string>;
  body!: Table<BodyEntry, string>;

  constructor(name = 'repwell') {
    super(name);
    this.version(1).stores({
      customExercises: 'id, name, updatedAt',
      templates: 'id, name, updatedAt',
      workouts: 'id, startedAt, endedAt, templateId, updatedAt',
      settings: 'id',
      snapshots: '++id, createdAt'
    });
    this.version(2).stores({ gyms: 'id, name, updatedAt' });
    this.version(3).stores({ body: 'id, date, updatedAt' });
  }
}

export let db = new RepwellDB();

/** For tests only. */
export function useDatabase(d: RepwellDB) {
  db = d;
}

export async function getSettings(): Promise<Settings> {
  const s = await db.settings.get('settings');
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) };
}

/** Changes some settings. Read and write happen in one transaction, so two quick changes both stick. */
export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  return db.transaction('rw', db.settings, async () => {
    const next = { ...(await getSettings()), ...patch, id: 'settings' as const, updatedAt: new Date().toISOString() };
    await db.settings.put(next);
    return next;
  });
}

/** Ask the browser not to clear our storage when space runs low. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch {
    /* not supported */
  }
  return false;
}
