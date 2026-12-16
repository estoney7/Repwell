import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, NumberBox } from './common';

/** Rounds away float noise such as 102.49999. */
const clean = (n: number) => Math.round(n * 100) / 100;

function Stepper({ label, value, step, big, fine, min = 0, onChange, integer = false }: { label: string; value: number | null; step: number; big: number; fine?: number; min?: number; onChange: (v: number | null) => void; integer?: boolean }) {
  const [typing, setTyping] = useState(false);
  const bump = (d: number) => onChange(Math.max(min, clean((value ?? 0) + d)));
  return (
    <div className="stp">
      <div className="stp-label">{label}</div>
      <div className="stp-row">
        <button className="stp-btn" aria-label={`${label} minus ${step}`} onClick={() => bump(-step)}>−</button>
        {typing ? (
          <NumberBox className="stp-input" label={label} value={value} onChange={(v) => { onChange(v == null ? null : integer ? Math.round(v) : v); setTyping(false); }} />
        ) : (
          <button className={`stp-val ${String(value ?? '').length > 4 ? 'long' : ''}`} aria-label={`${label}, tap to type`} onClick={() => setTyping(true)}>
            {value ?? '–'}
          </button>
        )}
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
  onTools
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
}) {
  return createPortal(
    <div className="stp-backdrop" onClick={onClose}>
      <div className="stp-panel" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="stp-head">
          <span className="clamp">{title}</span>
          <button className="link" onClick={onClose}>Done</button>
        </div>
        <div className="stp-grid">
          <Stepper label={`Weight (${unit})`} value={weight} step={weightStep} big={weightStep * 2} fine={weightStep / 2} onChange={onWeight} />
          <Stepper label="Reps" value={reps} step={1} big={5} onChange={onReps} integer />
        </div>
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
        <button
          className={`btn block big ${done ? '' : 'primary'}`}
          onClick={() => {
            onTick();
            onClose();
          }}
        >
          <Icon name="check" size={20} /> {done ? 'Mark not done' : 'Tick off this set'}
        </button>
      </div>
    </div>,
    document.body
  );
}

/**
 * Row that follows a sideways swipe: right to tick it off, left to delete.
 * Taps on the buttons inside keep working; only a clear sideways drag moves the row.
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
      set(dx);
    };
    const end = () => {
      if (state !== 'drag') {
        state = 'idle';
        return;
      }
      state = 'idle';
      if (dx >= TH) cbs.current.onRight();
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
