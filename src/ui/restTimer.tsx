import { useEffect, useState } from 'react';
import { formatClock } from '../lib/calc';
import { adjustRest, checkDone, remainingSec, setLockAlert, stopRest, subscribe, type TimerState } from '../lib/timer';
import { useSettings } from './common';

export function RestTimerBar() {
  const { timerSound, timerLockAlert } = useSettings();
  useEffect(() => setLockAlert(!!timerLockAlert && timerSound), [timerLockAlert, timerSound]);
  const [t, setT] = useState<TimerState | null>(null);
  const [, tick] = useState(0);
  useEffect(() => subscribe(setT), []);
  useEffect(() => {
    if (!t) return;
    const id = setInterval(() => {
      checkDone(timerSound);
      // Tidy away a finished timer after 30 seconds.
      if (t.endAt < Date.now() - 30_000) stopRest();
      tick((x) => x + 1);
    }, 250);
    return () => clearInterval(id);
  }, [t, timerSound]);
  if (!t) return null;
  const left = remainingSec(t);
  const done = left <= 0;
  const pct = Math.min(100, (1 - left / t.totalSec) * 100);
  return (
    <div className={`rest-bar ${done ? 'done' : ''}`} role="timer" aria-live="off">
      <div className="rest-fill" style={{ width: `${pct}%` }} />
      <button className="rest-btn" onClick={() => adjustRest(-15)} aria-label="15 seconds less">-15</button>
      <div className="rest-mid">
        <div className="rest-time">{done ? 'Go' : formatClock(left)}</div>
        <div className="small muted clamp">{done ? 'Rest is over' : `Rest · ${t.label}`}</div>
      </div>
      <button className="rest-btn" onClick={() => adjustRest(15)} aria-label="15 seconds more">+15</button>
      <button className="rest-btn" onClick={stopRest}>{done ? 'Close' : 'Skip'}</button>
    </div>
  );
}
