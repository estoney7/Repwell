// Rest alerts with the screen locked. iPhone does not let web apps schedule alerts on
// the phone, so a small server (push-server/, Cloudflare Workers) sends a push when the
// rest ends. Only a random device code, the push address and the end time are sent.

import { newId } from './ids';

/** Address of the deployed push server; empty until it is set up. */
export const PUSH_URL = '';

const KEY = 'repwell.push';

interface PushState {
  device: string;
  endpoint: string;
}

export function pushState(): PushState | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}

/** True on an iPhone home screen app (or any browser) that can receive web push. */
export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export function isHomeScreenApp(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
}

const b64ToBytes = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

/** Call from a tap: asks permission, subscribes, and remembers the subscription. */
export async function enablePush(): Promise<string | null> {
  if (!PUSH_URL) return 'The alert server is not set up yet.';
  if (!pushSupported()) return isHomeScreenApp() ? 'This phone does not support web alerts. iOS 16.4 or later is needed.' : 'Open Repwell from its home screen icon to turn this on. Safari tabs cannot get alerts.';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'Notifications are off for Repwell. Turn them on in iPhone Settings, Notifications, Repwell.';
  const reg = await navigator.serviceWorker.ready;
  const res = await fetch(`${PUSH_URL}/key`);
  if (!res.ok) return 'Could not reach the alert server. Try again with a connection.';
  const { publicKey } = (await res.json()) as { publicKey: string };
  let sub = await reg.pushManager.getSubscription();
  if (sub) {
    // A subscription made with another key cannot be reused.
    const k = sub.options.applicationServerKey;
    const same = k && btoaUrl(new Uint8Array(k)) === publicKey;
    if (!same) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  const state: PushState = { device: pushState()?.device ?? newId(), endpoint: sub.endpoint };
  localStorage.setItem(KEY, JSON.stringify(state));
  return null;
}

function btoaUrl(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function disablePush() {
  const s = pushState();
  localStorage.removeItem(KEY);
  if (s) void post('/cancel', { device: s.device });
  try {
    const reg = await navigator.serviceWorker.ready;
    await (await reg.pushManager.getSubscription())?.unsubscribe();
  } catch {
    /* already gone */
  }
}

function post(path: string, body: unknown) {
  return fetch(`${PUSH_URL}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => undefined);
}

/** Asks the server to alert at endAt. A newer call replaces the older one. */
export function scheduleRestPush(endAt: number) {
  const s = pushState();
  if (!s || !PUSH_URL) return;
  void post('/schedule', { device: s.device, endpoint: s.endpoint, at: endAt });
}

export function cancelRestPush() {
  const s = pushState();
  if (!s || !PUSH_URL) return;
  void post('/cancel', { device: s.device });
}

/** Sends an alert straight away, to check the setup. */
export async function testPush(): Promise<boolean> {
  const s = pushState();
  if (!s) return false;
  const r = await post('/test', { device: s.device, endpoint: s.endpoint });
  if (!r || !r.ok) return false;
  return ((await r.json()) as { ok: boolean }).ok;
}
