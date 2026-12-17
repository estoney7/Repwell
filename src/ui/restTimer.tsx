import { useEffect, useState } from 'react';
import { formatClock } from '../lib/calc';
import { adjustRest, checkDone, remainingSec, stopRest, subscribe, type TimerState } from '../lib/timer';
import { useSettings } from './common';

/** How long the big "Go" bar stays before shrinking to the small chip. */
const SHOW_DONE_MS = 6_000;
/** How long the small "Rest done" chip stays before going away on its own. */
const KEEP_CHIP_MS = 5 * 60_000;

/**
 * Rest timer pinned above the tab bar. Tap the time to shrink it to a small chip in
 * the corner (tap the chip to bring it back). When rest ends it shows "Go" for a few
 * seconds, then shrinks to a chip that counts up ("Rest done, 0:40 ago"), so after a
 * buzz with the phone down you can still see what it was. The chip goes away when
 * the next rest starts, when tapped, or after 5 minutes.
 */
export function RestTimerBar() {
  const { timerSound } = useSettings();
  const [t, setT] = useState<TimerState | null>(null);
  const [small, setSmall] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => subscribe((s) => { setT(s); setSmall(false); }), []);
  useEffect(() => {
    if (!t) return;
    const id = setInterval(() => {
      checkDone(timerSound);
      if (t.endAt < Date.now() - KEEP_CHIP_MS) stopRest();
      tick((x) => x + 1);
    }, 250);
    return () => clearInterval(id);
  }, [t, timerSound]);
  if (!t) return null;
  const left = remainingSec(t);
  const done = left <= 0;
  const since = Math.floor((Date.now() - t.endAt) / 1000);
  const collapsed = small || (done && Date.now() - t.endAt > SHOW_DONE_MS);
  if (collapsed) {
    return (
      <button
        className={`rest-chip-mini ${done ? 'done' : ''}`}
        role="timer"
        aria-label={done ? `Rest done ${formatClock(since)} ago, tap to clear` : `Rest ${formatClock(left)} left, tap to show the timer`}
        onClick={() => (done ? stopRest() : setSmall(false))}
      >
        {done ? (
          <>
            <span className="dot" /> Rest done · {formatClock(since)} ago
          </>
        ) : (
          <>
            <span className="ring" style={{ ['--p' as string]: `${Math.min(100, (1 - left / t.totalSec) * 100)}%` }} />
            Rest {formatClock(left)}
          </>
        )}
      </button>
    );
  }
  const pct = Math.min(100, (1 - left / t.totalSec) * 100);
  return (
    <div className={`rest-bar ${done ? 'done' : ''}`} role="timer" aria-live="off">
      <div className="rest-fill" style={{ width: `${pct}%` }} />
      <button className="rest-btn" onClick={() => adjustRest(-15)} aria-label="15 seconds less">-15</button>
      <button className="rest-mid" onClick={() => setSmall(true)} aria-label="Shrink the timer">
        <div className="rest-time">{done ? 'Go' : formatClock(left)}</div>
        <div className="small muted clamp">{done ? 'Rest is over' : `Rest · ${t.label}`}</div>
      </button>
      <button className="rest-btn" onClick={() => adjustRest(15)} aria-label="15 seconds more">+15</button>
      <button className="rest-btn" onClick={stopRest}>{done ? 'Close' : 'Skip'}</button>
    </div>
  );
}
