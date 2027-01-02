import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, NumberBox, useKeyboardLift } from './common';
import { formatClock } from '../lib/calc';
import { adjustRest, remainingSec, stopRest, subscribe, type TimerState } from '../lib/timer';

/** Rounds away float noise such as 102.49999. */
const clean = (n: number) => Math.round(n * 100) / 100;

/**
 * iPhone does not move focus to a tapped button, so a typed number would still be
 * sitting in its field. Blurring first saves it (the field saves on blur) before a
 * plus, minus, Done or tick acts on it.
 */
const saveTyped = () => {
  const a = document.activeElement;
  if (a instanceof HTMLInputElement && a.id !== 'kb-prime') a.blur();
};

/**
 * iPhone only brings up the keyboard when a field is focused during the tap itself, but
 * the stepper's field does not exist yet at that moment. So the tap focuses this hidden
 * field first, and the stepper then moves focus to its own field, keeping the keyboard up.
 */
/**
 * Before opening the panel for a set: if that row would end up under the panel, move
 * the page just enough to show it above, at once (no smooth scroll still running when
 * the page is held still). Rows already in view are left where they are.
 */
export function keepRowAbovePanel(row: Element) {
  const r = row.getBoundingClientRect();
  const panelTop = window.innerHeight - 380;
  if (r.bottom > panelTop) window.scrollBy(0, r.bottom - panelTop + 12);
  else if (r.top < 70) window.scrollBy(0, r.top - 70);
}

export function primeKeyboard() {
  let el = document.getElementById('kb-prime') as HTMLInputElement | null;
  if (!el) {
    el = document.createElement('input');
    el.id = 'kb-prime';
    el.setAttribute('inputmode', 'decimal');
    el.setAttribute('aria-hidden', 'true');
    el.tabIndex = -1;
    el.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0;pointer-events:none;';
    document.body.appendChild(el);
  }
  el.focus({ preventScroll: true });
}

export function Stepper({ label, value, step, big, fine, min = 0, onChange, integer = false, startTyping = false }: { label: string; value: number | null; step: number; big: number; fine?: number; min?: number; onChange: (v: number | null) => void; integer?: boolean; startTyping?: boolean }) {
  // A typed number is saved when the field loses focus, which happens just before a
  // plus or minus tap runs, so the bump starts from what was typed, not the old value.
  const latest = useRef(value);
  latest.current = value;
  // Numbers roll up or down like an odometer when a button changes them.
  const [roll, setRoll] = useState<{ n: number; dir: 'up' | 'down' } | null>(null);
  const bump = (d: number) => {
    saveTyped();
    const n = Math.max(min, clean((latest.current ?? 0) + d));
    latest.current = n;
    setRoll((r) => ({ n: (r?.n ?? 0) + 1, dir: d > 0 ? 'up' : 'down' }));
    onChange(n);
  };
  return (
    <div className="stp">
      <div className="stp-label">{label}</div>
      <div className="stp-row">
        <button className="stp-btn" aria-label={`${label} minus ${step}`} onClick={() => bump(-step)}>−</button>
        {/* Always a field, so one tap on the number brings up the keyboard. */}
        <NumberBox
          key={roll?.n ?? 0}
          className={`stp-input ${roll ? `roll-${roll.dir}` : ''}`}
          label={label}
          value={value}
          autoFocus={startTyping}
          fit
          onChange={(v) => {
            const n = v == null ? null : integer ? Math.round(v) : v;
            latest.current = n;
            onChange(n);
          }}
        />
        <button className="stp-btn" aria-label={`${label} plus ${step}`} onClick={() => bump(step)}>+</button>
      </div>
      {/* Weight also gets a half step (2.5 lb or 1.25 kg) for small jumps, beside the big jumps. */}
      <div className={`stp-chips ${fine ? 'four' : ''}`}>
        <button onClick={() => bump(-big)}>−{big}</button>
        {fine && <button className="fine" aria-label={`${label} minus ${fine}`} onClick={() => bump(-fine)}>−{fine}</button>}
        {fine && <button className="fine" aria-label={`${label} plus ${fine}`} onClick={() => bump(fine)}>+{fine}</button>}
        <button onClick={() => bump(big)}>+{big}</button>
      </div>
    </div>
  );
}

/**
 * Bottom panel for one set: big plus and minus buttons for weight and reps, so no
 * keyboard is needed. Tap a number to type it instead. Changes save as you tap.
 */
export function SetStepper({
  title,
  unit,
  weight,
  reps,
  weightStep,
  done,
  onWeight,
  onReps,
  onTick,
  onClose,
  info,
  onTools,
  focus,
  timed,
  offer,
  offerHint,
  record
}: {
  title: string;
  unit: string;
  weight: number | null;
  reps: number | null;
  weightStep: number;
  done: boolean;
  onWeight: (v: number | null) => void;
  onReps: (v: number | null) => void;
  onTick: () => void;
  onClose: () => void;
  info?: ReactNode;
  onTools?: () => void;
  /** Open with this number ready to type, keyboard up. */
  focus?: 'weight' | 'reps';
  /** A timed exercise: seconds take the place of reps, with a stopwatch. */
  timed?: { sec: number | null; onSec: (v: number | null) => void };
  /** Carry this weight to the sets left (see spread.tsx). */
  offer?: ReactNode;
  /** Shown in the offer's place until there is one, so the buttons above never move under a thumb. */
  offerHint?: string;
  /** What this set needs for a record. */
  record?: string | null;
}) {
  // The stopwatch counts from a clock time, so it stays right if the screen sleeps.
  // However the panel is left, a running stopwatch is stopped and its time kept.
  const [since, setSince] = useState<number | null>(null);
  const [, redraw] = useState(0);
  useEffect(() => {
    if (since == null) return;
    const id = setInterval(() => redraw((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [since]);
  const elapsed = since == null ? 0 : Math.max(1, Math.round((Date.now() - since) / 1000));
  const settle = () => {
    saveTyped();
    if (since == null || !timed) return;
    timed.onSec(elapsed);
    setSince(null);
  };
  // Hold the page still while the panel is open. Otherwise iPhone scrolls the page when
  // the keyboard opens for a typed number, and you lose your place in the list.
  // The scroll position is put back exactly on close.
  useEffect(() => {
    const y = window.scrollY;
    const b = document.body.style;
    const prev = { position: b.position, top: b.top, left: b.left, right: b.right, width: b.width };
    b.position = 'fixed';
    b.top = `-${y}px`;
    b.left = '0';
    b.right = '0';
    b.width = '100%';
    document.body.classList.add('stp-open');
    return () => {
      document.body.classList.remove('stp-open');
      Object.assign(b, prev);
      window.scrollTo(0, y);
    };
  }, []);
  // Keep the panel just above the iPhone keyboard while typing.
  const lift = useKeyboardLift();
  useEffect(() => () => {
    const a = document.activeElement;
    if (a instanceof HTMLInputElement && a.id === 'kb-prime') a.blur();
  }, []);
  return createPortal(
    <div className="stp-backdrop" onClick={() => { settle(); onClose(); }} style={lift ? { paddingBottom: lift } : undefined}>
      <div className="stp-panel" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <RestLine />
        <div className="stp-head">
          <span className="stp-title"><span className="clamp">{title.replace(/ · [^·]*$/, '')}</span><span>{title.match(/ · [^·]*$/)?.[0]}</span></span>
          <button className="link" onClick={() => { settle(); onClose(); }}>Close</button>
        </div>
        <div className="stp-grid">
          <Stepper label={`Weight (${unit})`} value={weight} step={weightStep} big={weightStep * 4} fine={weightStep / 2} onChange={onWeight} startTyping={focus === 'weight'} />
          {timed ? (
            <Stepper label="Time (s)" value={timed.sec} step={5} big={30} onChange={timed.onSec} integer startTyping={focus === 'reps'} />
          ) : (
            <Stepper label="Reps" value={reps} step={1} big={5} onChange={onReps} integer startTyping={focus === 'reps'} />
          )}
        </div>
        {timed && (
          <button className={`btn block hold ${since != null ? 'on' : ''}`} onClick={() => (since == null ? (saveTyped(), setSince(Date.now())) : settle())}>
            <Icon name="timer" size={18} />
            {since == null ? 'Start stopwatch' : <><strong className="hold-clock">{formatClock(elapsed)}</strong> Stop</>}
          </button>
        )}
        {record && <div className="stp-record small"><Icon name="trophy" size={14} /> {record}</div>}
        {(info || onTools) && (
          <div className="stp-info">
            <span className="grow">{info}</span>
            {onTools && (
              <button className="link" onClick={onTools}>
                <Icon name="calc" size={16} /> Tools
              </button>
            )}
          </div>
        )}
        {(offer || offerHint) && <div className="stp-offer">{offer || <span className="muted small">{offerHint}</span>}</div>}
        <button
          className="btn block big primary"
          onClick={() => {
            settle();
            if (!done) onTick();
            onClose();
          }}
        >
          <Icon name="check" size={20} /> {done ? 'Save' : 'Tick off this set'}
        </button>
        {/* Small and apart: the big button never takes a tick away (3.3.1). */}
        {done && <button className="link stp-undo" onClick={() => { settle(); onTick(); onClose(); }}>Mark not done</button>}
      </div>
    </div>,
    document.body
  );
}

/** The rest timer, since this panel covers it. On top, so nothing under a thumb moves when it goes. */
function RestLine() {
  const [t, setT] = useState<TimerState | null>(null);
  const [, redraw] = useState(0);
  useEffect(() => subscribe(setT), []);
  useEffect(() => {
    if (!t) return;
    const id = setInterval(() => redraw((n) => n + 1), 250);
    return () => clearInterval(id);
  }, [t]);
  if (!t || t.endAt < Date.now() - 6_000) return null;
  const left = remainingSec(t);
  return (
    <div className={`stp-rest ${left <= 0 ? 'done' : ''}`} role="timer" aria-live="off">
      <span className="grow">{left > 0 ? <>Rest <strong>{formatClock(left)}</strong></> : <strong>Rest is over, go</strong>}</span>
      {left > 0 && <button onClick={() => adjustRest(-15)} aria-label="15 seconds less">−15</button>}
      {left > 0 && <button onClick={() => adjustRest(15)} aria-label="15 seconds more">+15</button>}
      {left > 0 && <button onClick={stopRest}>Skip</button>}
    </div>
  );
}

/** A thumb that slid less than this while pressing a button still meant to tap it. */
const SLIPPED_TAP_PX = 32;

/**
 * Row that follows a sideways swipe: right to tick it off, left to delete.
 * Taps on the buttons inside keep working, also when the thumb slips sideways a little;
 * only a clear sideways drag moves the row.
 */
export function SwipeRow({ children, onRight, onLeft, rightLabel, leftLabel }: { children: ReactNode; onRight: () => void; onLeft: () => void; rightLabel: string; leftLabel: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const cbs = useRef({ onRight, onLeft });
  cbs.current = { onRight, onLeft };
  useEffect(() => {
    const el = ref.current!;
    const box = wrap.current!;
    let x0 = 0, y0 = 0, dx = 0;
    let state: 'idle' | 'maybe' | 'drag' = 'idle';
    let furthest = 0;
    let pressed: HTMLElement | null = null;
    const TH = 80;
    const set = (x: number, anim = false) => {
      el.style.transition = anim ? 'transform 0.2s ease-out' : 'none';
      el.style.transform = x ? `translateX(${x}px)` : '';
      box.dataset.dir = x > 0 ? 'right' : x < 0 ? 'left' : '';
      box.dataset.armed = Math.abs(x) >= TH ? '1' : '';
    };
    const start = (e: TouchEvent) => {
      if (e.touches.length > 1) return;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
      dx = 0;
      furthest = 0;
      pressed = (e.target as Element).closest<HTMLElement>('button:not(:disabled)');
      state = 'maybe';
    };
    const move = (e: TouchEvent) => {
      if (state === 'idle') return;
      const x = e.touches[0].clientX - x0;
      const y = e.touches[0].clientY - y0;
      if (state === 'maybe') {
        if (Math.abs(x) < 10 && Math.abs(y) < 10) return;
        if (Math.abs(x) > Math.abs(y) * 1.4) {
          state = 'drag';
          (document.activeElement as HTMLElement | null)?.blur?.();
        } else {
          state = 'idle';
          return;
        }
      }
      e.preventDefault();
      dx = Math.max(-140, Math.min(140, x));
      furthest = Math.max(furthest, Math.abs(dx));
      set(dx);
    };
    const end = (e: TouchEvent) => {
      if (state !== 'drag') {
        state = 'idle';
        return;
      }
      state = 'idle';
      // This touch is dealt with here, so the browser must not add a tap of its own.
      if (e.cancelable) e.preventDefault();
      if (e.type === 'touchend' && furthest < SLIPPED_TAP_PX) pressed?.click();
      else if (dx >= TH) cbs.current.onRight();
      else if (dx <= -TH) cbs.current.onLeft();
      set(0, true);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);
  return (
    <div className="swipe" ref={wrap}>
      <div className="swipe-bg right"><Icon name="check" size={18} /> {rightLabel}</div>
      <div className="swipe-bg left">{leftLabel} <Icon name="trash" size={18} /></div>
      <div className="swipe-fg" ref={ref}>{children}</div>
    </div>
  );
}
