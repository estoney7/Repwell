import { useSyncExternalStore } from 'react';

/*
 * Keeps the installed app current (3.3.3). A new version downloads in the background and is
 * used the next time the app opens. Before, the page restarted itself as soon as the download
 * was done, a few seconds after opening, in the middle of whatever was on screen.
 */
let ready = false;
const listeners = new Set<() => void>();

/** Asking the server for a new version waits until the app has opened. */
const SETTLE_MS = 3000;

export function installUpdates() {
  const sw = navigator.serviceWorker;
  if (!import.meta.env.PROD || !sw) return;
  // On the very first visit the worker takes over a page that is already current.
  let hadWorker = !!sw.controller;
  sw.addEventListener('controllerchange', () => {
    if (hadWorker) {
      ready = true;
      listeners.forEach((l) => l());
    }
    hadWorker = true;
  });
  // A part of the old version loaded only when needed can be gone once the new one is in.
  addEventListener('vite:preloadError', () => {
    if (ready) location.reload();
  });
  setTimeout(() => {
    sw.register('./sw.js', { scope: './' })
      .then((reg) => {
        const check = () => void reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
        setInterval(check, 60 * 60 * 1000);
      })
      .catch(() => {});
  }, SETTLE_MS);
}

/** True once a newer version is on the phone and will be used at the next start. */
export const updateReady = () => ready;

/** The same, for a screen that shows it. */
export const useUpdateReady = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    updateReady
  );
