import type { Exercise } from './types';

// Exercise library: Free Exercise DB by yuhonas, released into the public domain
// (Unlicense). https://github.com/yuhonas/free-exercise-db
export const IMAGE_BASE = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';

type Raw = Omit<Exercise, 'source'>;
let cache: Exercise[] | null = null;

export async function loadLibrary(): Promise<Exercise[]> {
  if (cache) return cache;
  const mod = (await import('../data/exercises.json')).default as Raw[];
  cache = mod.map((e) => ({ ...e, source: 'library' as const }));
  return cache;
}

export function imageUrl(path: string): string {
  return /^(https?:|data:|blob:)/.test(path) ? path : IMAGE_BASE + path;
}

export function normaliseName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(the|with|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
