// Keeps the photos of every exercise in your templates on the phone, so they show in a gym
// with no signal (2.47). They go in the same cache the service worker serves photos from.
// Photos of other exercises are kept the first time they are viewed.

import { db } from './db';
import { IMAGE_BASE, imageUrl, loadLibrary } from './library';
import type { Exercise, Template } from './types';

/** The cache name in vite.config.ts (runtimeCaching). */
export const PHOTO_CACHE = 'exercise-images';
const AT_ONCE = 4;
/** After this many failures in a row the rest wait for the next time the app opens. */
const GIVE_UP = 4;

/** Web addresses of the photos used by these templates, each once, in template order. */
export function photoUrls(templates: Pick<Template, 'items' | 'archived'>[], exercises: Pick<Exercise, 'id' | 'images' | 'baseId'>[]): string[] {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const urls = new Set<string>();
  for (const t of templates) {
    if (t.archived) continue;
    for (const item of t.items) {
      const ex = byId.get(item.exerciseId);
      // A program exercise without photos of its own borrows those of the library exercise it is based on.
      const images = ex?.images.length ? ex.images : ex?.baseId ? byId.get(ex.baseId)?.images ?? [] : [];
      for (const i of images) if (imageUrl(i).startsWith(IMAGE_BASE)) urls.add(imageUrl(i));
    }
  }
  return [...urls];
}

async function wanted(): Promise<string[]> {
  const [templates, customs, library] = await Promise.all([db.templates.toArray(), db.customExercises.toArray(), loadLibrary()]);
  return photoUrls(templates, [...library, ...customs]);
}

const openCache = () => caches.open(PHOTO_CACHE);

async function missing(urls: string[]): Promise<string[]> {
  const have = new Set((await (await openCache()).keys()).map((r) => r.url));
  return urls.filter((u) => !have.has(u));
}

export interface PhotoStatus {
  total: number;
  saved: number;
}

/** How many of the photos your templates need are on the phone, or null where the browser cannot keep any. */
export async function photoStatus(): Promise<PhotoStatus | null> {
  if (typeof caches === 'undefined') return null;
  const urls = await wanted();
  return { total: urls.length, saved: urls.length - (await missing(urls)).length };
}

let running: Promise<PhotoStatus | null> | null = null;

/** Downloads the photos that are not on the phone yet, a few at a time. Safe to call again at any time. */
export function savePhotos(onProgress?: (s: PhotoStatus) => void): Promise<PhotoStatus | null> {
  running ??= run(onProgress).finally(() => (running = null));
  return running;
}

async function run(onProgress?: (s: PhotoStatus) => void): Promise<PhotoStatus | null> {
  if (typeof caches === 'undefined') return null;
  const urls = await wanted();
  const todo = await missing(urls);
  const status = { total: urls.length, saved: urls.length - todo.length };
  if (!todo.length) return status;
  const cache = await openCache();
  let failed = 0;
  const worker = async () => {
    for (let url = todo.shift(); url && failed < GIVE_UP; url = todo.shift()) {
      try {
        const res = await fetch(url, { mode: 'cors' });
        if (!res.ok) throw new Error(String(res.status));
        await cache.put(url, res);
        failed = 0;
        status.saved++;
        onProgress?.({ ...status });
      } catch {
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return status;
}

/** Called once when the app opens: waits until things have settled, then fills in what is missing. */
export function savePhotosSoon(): () => void {
  const t = setTimeout(() => {
    const dataSaver = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (navigator.onLine && !dataSaver) void savePhotos().catch(() => undefined);
  }, 6000);
  return () => clearTimeout(t);
}
