import { updateReady } from '../lib/update';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './common';

/**
 * Pull down at the top of the page to refresh. Shows a small spinner that follows the
 * finger, then runs `onRefresh` once it passes the threshold and is let go.
 */
export function PullRefresh({ onRefresh }: { onRefresh: () => Promise<string | void> }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const cb = useRef(onRefresh);
  cb.current = onRefresh;
  const TH = 70;

  useEffect(() => {
    let y0 = 0, x0 = 0, d = 0;
    let state: 'idle' | 'maybe' | 'pull' = 'idle';
    const start = (e: TouchEvent) => {
      if (window.scrollY > 0 || e.touches.length > 1 || document.body.style.position === 'fixed') return;
      if ((e.target as HTMLElement).closest('.sheet, .stp-panel, [data-own-drag], .swipe')) return;
      y0 = e.touches[0].clientY;
      x0 = e.touches[0].clientX;
      d = 0;
      state = 'maybe';
    };
    const move = (e: TouchEvent) => {
      if (state === 'idle') return;
      const dy = e.touches[0].clientY - y0;
      const dx = e.touches[0].clientX - x0;
      if (state === 'maybe') {
        if (Math.abs(dy) < 8) return;
        if (dy < 0 || Math.abs(dx) > dy || window.scrollY > 0) { state = 'idle'; return; }
        state = 'pull';
      }
      e.preventDefault();
      d = Math.min(120, dy * 0.5);
      setPull(d);
    };
    const end = async () => {
      if (state !== 'pull') { state = 'idle'; return; }
      state = 'idle';
      if (d >= TH * 0.75) {
        setBusy(true);
        setPull(TH * 0.75);
        try {
          const msg = await cb.current();
          setNote(msg || 'Up to date');
        } catch {
          setNote('Could not refresh');
        }
        setBusy(false);
        setTimeout(() => setNote(''), 2500);
      }
      setPull(0);
    };
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
    return () => {
      document.removeEventListener('touchstart', start);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    };
  }, []);

  const shown = pull > 0 || busy;
  return (
    <>
      <div className={`ptr ${shown ? 'on' : ''} ${busy ? 'busy' : ''}`} style={{ height: shown ? pull : 0 }} aria-hidden={!shown}>
        <span className="ptr-icon" style={{ transform: busy ? undefined : `rotate(${pull * 3}deg)`, opacity: Math.min(1, pull / (TH * 0.75)) }}>
          <Icon name="refresh" size={20} />
        </span>
      </div>
      {note && <p className="ptr-note muted small" role="status">{note}</p>}
    </>
  );
}

/** Asks for a new app version and runs the automatic backup if it is set up. */
export async function refreshApp(): Promise<string> {
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => undefined);
  await reg?.update().catch(() => {});
  // A new version is used the next time the app opens (lib/update.ts).
  const app = reg?.installing || updateReady() ? 'New version ready next time you open the app' : 'Up to date';
  const { cloudBackup, getCloud } = await import('../lib/cloud');
  if (!getCloud()) return app;
  const r = await cloudBackup();
  return r === 'saved' ? `${app}, backup saved` : r === 'error' ? `${app}, backup failed (see Settings)` : `${app}, backup current`;
}
