import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../src/lib/db';
import { cloudBackup, fetchCloudBackup, getCloud, setCloud } from '../src/lib/cloud';

const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
(globalThis as any).dispatchEvent ??= () => true;

let file: { content: string; sha: string } | null = null;
const calls: string[] = [];
beforeEach(() => {
  store.clear();
  file = null;
  calls.length = 0;
  vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
    const method = init.method ?? 'GET';
    calls.push(method);
    expect(init.headers.Authorization).toBe('Bearer test-key');
    if (method === 'GET') return file ? new Response(JSON.stringify({ ...file, encoding: 'base64' })) : new Response('{}', { status: 404 });
    const body = JSON.parse(init.body);
    if (file && body.sha !== file.sha) return new Response('{}', { status: 409 });
    file = { content: body.content, sha: 'sha' + calls.length };
    return new Response(JSON.stringify({ content: { sha: file.sha } }), { status: file ? 200 : 201 });
  });
});

describe('automatic GitHub backup', () => {
  it('does nothing until set up', async () => {
    expect(await cloudBackup()).toBe('off');
  });

  it('saves, skips when nothing changed, updates with the file sha, and restores', async () => {
    setCloud({ repo: 'me/repwell-backups', token: 'test-key' });
    await db.templates.put({ id: 't1', name: 'Day 1', notes: '', items: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' });
    expect(await cloudBackup()).toBe('saved');
    expect(getCloud()?.lastAt).toBeTruthy();
    expect(await cloudBackup()).toBe('unchanged');
    await db.templates.put({ id: 't2', name: 'Day 2', notes: '', items: [], createdAt: '2026-01-01', updatedAt: '2026-01-01' });
    expect(await cloudBackup()).toBe('saved');
    const b = await fetchCloudBackup();
    expect(b.data.templates.map((t) => t.name).sort()).toEqual(['Day 1', 'Day 2']);
    expect(JSON.stringify(b)).not.toContain('test-key');
  });

  it('records a plain error when the key is refused', async () => {
    setCloud({ repo: 'me/repwell-backups', token: 'test-key' });
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }));
    expect(await cloudBackup(true)).toBe('error');
    expect(getCloud()?.lastError).toMatch(/did not accept/);
  });
});
