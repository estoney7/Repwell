import { createContext, useContext, useMemo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Exercise, Settings } from '../lib/types';
import { DEFAULT_SETTINGS } from '../lib/types';
import { makeLoadFactor, type LoadFactor } from '../lib/load';
import { roleOf } from '../lib/workouts';

export const SettingsContext = createContext<Settings>(DEFAULT_SETTINGS);
export const useSettings = () => useContext(SettingsContext);

export const ExercisesContext = createContext<{ all: Exercise[]; byId: Map<string, Exercise> }>({ all: [], byId: new Map() });
export const useExercises = () => useContext(ExercisesContext);

/** How many times each exercise's logged weight counts in total lifted (pairs of dumbbells count twice). */
export function useLoadFactor(): LoadFactor {
  const { byId } = useExercises();
  const { loadCount } = useSettings();
  return useMemo(() => makeLoadFactor(byId, loadCount), [byId, loadCount]);
}

export function exerciseName(byId: Map<string, Exercise>, id: string) {
  return byId.get(id)?.name ?? 'Unknown exercise';
}

/** The name for a card or list row: says so when it is only the warm ups for the exercise. */
export function entryName(byId: Map<string, Exercise>, x: { exerciseId: string; sets: { type: string }[] }) {
  return `${exerciseName(byId, x.exerciseId)}${roleOf(x.sets) === 'warmup' ? ' (warm up)' : ''}`;
}

/** Exercise names for a one line preview, each exercise once. */
export function exerciseNames(byId: Map<string, Exercise>, list: { exerciseId: string }[]) {
  return [...new Set(list.map((x) => x.exerciseId))].map((id) => exerciseName(byId, id));
}

let sheetDepth = 0;
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * How much of the screen the iPhone keyboard covers, so a panel at the bottom can sit above it.
 * Small gaps (browser bars) and pinch zoom are not the keyboard.
 */
export function useKeyboardLift(): number {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => {
      const gap = window.innerHeight - (vv.height + vv.offsetTop);
      setLift(vv.scale < 1.05 && gap > 80 ? Math.round(gap) : 0);
    };
    on();
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    return () => {
      vv.removeEventListener('resize', on);
      vv.removeEventListener('scroll', on);
    };
  }, []);
  return lift;
}

/**
 * Bottom sheet, as tall as what is in it. `tall` keeps it full height, for lists that change
 * length while you search or filter. Slides up when opened; drag the handle or header down, or pull the
 * content down when it is scrolled to the top, to close it. A short fast flick closes too.
 * With `beforeClose`, returning false keeps it open (see useUnsaved).
 */
export function Sheet({ title, onClose, children, actions, beforeClose, notice, tall }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode; beforeClose?: () => boolean; notice?: ReactNode; tall?: boolean }) {
  const lift = useKeyboardLift();
  const sheetRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const beforeRef = useRef(beforeClose);
  beforeRef.current = beforeClose;

  // Lock the page behind the sheet. iPhone Safari ignores overflow:hidden on body,
  // so pin the body in place and put the scroll position back afterwards.
  useEffect(() => {
    const y = window.scrollY;
    const b = document.body.style;
    const prev = { position: b.position, top: b.top, width: b.width };
    sheetDepth++;
    if (sheetDepth === 1) {
      b.position = 'fixed';
      b.top = `-${y}px`;
      b.width = '100%';
    }
    return () => {
      sheetDepth--;
      if (sheetDepth === 0) {
        Object.assign(b, prev);
        window.scrollTo(0, y);
      }
    };
  }, []);

  /** Slides back up after a pull that did not close it. */
  const settle = () => {
    const el = sheetRef.current;
    if (!el) return;
    el.style.transition = 'transform 0.25s cubic-bezier(0.2, 0.9, 0.3, 1)';
    el.style.transform = 'translateY(0)';
    if (backRef.current) {
      backRef.current.style.transition = 'opacity 0.25s';
      backRef.current.style.opacity = '1';
    }
  };

  const animateClose = () => {
    if (closing.current) return;
    if (beforeRef.current && !beforeRef.current()) return settle();
    closing.current = true;
    const el = sheetRef.current;
    if (!el || reduceMotion()) return closeRef.current();
    el.style.transition = 'transform 0.16s cubic-bezier(0.3, 0.2, 0.7, 0.8)';
    el.style.transform = 'translateY(100%)';
    if (backRef.current) {
      backRef.current.style.transition = 'opacity 0.16s';
      backRef.current.style.opacity = '0';
    }
    setTimeout(() => closeRef.current(), 160);
  };

  useEffect(() => {
    const el = sheetRef.current!;
    let startY = 0, startX = 0, startT = 0, dy = 0;
    let state: 'idle' | 'maybe' | 'drag' | 'scroll' = 'idle';
    let canDrag = false;
    const setY = (y: number) => {
      el.style.transform = `translateY(${y}px)`;
      if (backRef.current) backRef.current.style.opacity = String(Math.max(0.2, 1 - y / (el.offsetHeight || 1)));
    };
    const start = (e: TouchEvent) => {
      if (closing.current || e.touches.length > 1) return;
      const t = e.target as HTMLElement;
      // A sheet opened from inside another sheet handles its own drags.
      if (t.closest('.sheet') !== el) return;
      // Rows that drag on their own (reorder grips) are left alone.
      if (t.closest('[data-own-drag]')) return;
      const inHead = !!t.closest('.sheet-grip, .sheet-head');
      const inBody = bodyRef.current?.contains(t);
      // Text boxes and sliders keep their own gestures.
      if (t.closest('input[type=range], textarea, select')) return;
      canDrag = inHead || (!!inBody && (bodyRef.current!.scrollTop <= 0));
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      startT = Date.now();
      dy = 0;
      state = canDrag ? 'maybe' : 'idle';
    };
    const move = (e: TouchEvent) => {
      if (state === 'idle' || state === 'scroll') return;
      const y = e.touches[0].clientY - startY;
      const x = e.touches[0].clientX - startX;
      if (state === 'maybe') {
        if (Math.abs(y) < 6 && Math.abs(x) < 6) return;
        // Only a downward, mostly vertical pull drags the sheet; anything else scrolls.
        if (y > 0 && Math.abs(y) > Math.abs(x) * 1.2) {
          state = 'drag';
          el.style.transition = 'none';
          (document.activeElement as HTMLElement | null)?.blur?.();
        } else {
          state = 'scroll';
          return;
        }
      }
      e.preventDefault();
      dy = y > 0 ? y : y / 4;
      setY(Math.max(0, dy));
    };
    const end = () => {
      if (state !== 'drag') {
        state = 'idle';
        return;
      }
      state = 'idle';
      const v = dy / Math.max(1, Date.now() - startT);
      if (dy > el.offsetHeight * 0.25 || (v > 0.5 && dy > 30)) animateClose();
      else settle();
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
    <div className="sheet-backdrop" onClick={animateClose} style={lift ? { paddingBottom: lift } : undefined}>
      <div className="sheet-dim" ref={backRef} />
      <div className={`sheet ${tall ? 'tall' : ''}`} ref={sheetRef} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true"><span /></div>
        <div className="sheet-head">
          <button className="link" onClick={animateClose}>Close</button>
          <h2>{title}</h2>
          <div className="sheet-actions">{actions}</div>
        </div>
        {notice}
        <div className="sheet-body" ref={bodyRef}>{children}</div>
      </div>
    </div>
  );
}

/**
 * Keeps a sheet with unsaved edits from closing by accident (Close, a tap beside it, or a
 * swipe down). Spread the result on the Sheet; it asks to save or discard first.
 */
export function useUnsaved(dirty: boolean, onSave: () => void, onClose: () => void) {
  const [asking, setAsking] = useState(false);
  const now = useRef(dirty);
  now.current = dirty;
  return {
    beforeClose: () => {
      if (!now.current) return true;
      setAsking(true);
      return false;
    },
    notice: asking && dirty && (
      <div className="unsaved" role="alert">
        <span className="grow">Your changes are not saved.</span>
        <button className="btn small" onClick={onClose}>Discard</button>
        <button className="btn small primary" onClick={onSave}>Save</button>
      </div>
    )
  };
}

/**
 * Number box tuned for the gym: decimal keypad on iPhone, selects all on focus so
 * a new value replaces the old one, and only commits on blur or Enter.
 */
export function NumberBox({
  value,
  onChange,
  placeholder,
  label,
  step = 'any',
  className = '',
  autoFocus = false,
  fit = false
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  label: string;
  step?: string;
  className?: string;
  autoFocus?: boolean;
  /** Shrink the text until the whole number shows (down to 16px, the size that stops iPhone zooming in). */
  fit?: boolean;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const focused = useRef(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) box.current?.focus({ preventScroll: true });
  }, [autoFocus]);
  useEffect(() => {
    if (!focused.current) setText(value == null ? '' : String(value));
  }, [value]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!fit || !el) return;
    const shrink = () => {
      el.style.fontSize = '';
      let size = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth && size > 16) {
        size = Math.max(16, size - 0.5);
        el.style.setProperty('font-size', `${size}px`, 'important');
      }
    };
    shrink();
    window.addEventListener('resize', shrink);
    return () => window.removeEventListener('resize', shrink);
  }, [fit, text]);
  const commit = () => {
    const t = text.trim().replace(',', '.');
    const n = t === '' ? null : Number(t);
    if (n != null && !Number.isFinite(n)) {
      setText(value == null ? '' : String(value));
      return;
    }
    if (n !== value) onChange(n);
  };
  return (
    <input
      ref={box}
      className={`num ${className}`}
      aria-label={label}
      inputMode="decimal"
      enterKeyHint="done"
      type="text"
      step={step}
      value={text}
      placeholder={placeholder}
      onFocus={(e) => {
        focused.current = true;
        const el = e.currentTarget;
        requestAnimationFrame(() => el.setSelectionRange(0, el.value.length));
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        focused.current = false;
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/** A small round "i" that opens and closes an explanation under the panel's heading. */
export function InfoNote({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`info-btn ${open ? 'on' : ''}`} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="info" size={18} />
      </button>
      {open && <p className="info-note small">{children}</p>}
    </>
  );
}

/** A number that runs up to its value once, when it first shows. Shown straight away with Reduce Motion. */
export function CountUp({ value, format }: { value: number; format: (v: number) => ReactNode }) {
  const [v, setV] = useState(() => (reduceMotion() ? value : 0));
  useEffect(() => {
    if (reduceMotion()) return setV(value);
    const from = performance.now(), ms = 900;
    let id = 0;
    const step = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - from) / ms));
      setV(p >= 1 ? value : value * (1 - (1 - p) ** 3));
      if (p < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    // Frames stop while the app is in the background; the real number is always shown in the end.
    const end = setTimeout(() => setV(value), ms + 100);
    return () => { cancelAnimationFrame(id); clearTimeout(end); };
  }, [value]);
  return <>{format(v)}</>;
}

export type IconName = 'check' | 'plus' | 'link' | 'more' | 'trash' | 'up' | 'down' | 'timer' | 'trophy' | 'search' | 'back' | 'dumbbell' | 'history' | 'list' | 'book' | 'gear' | 'chevron' | 'play' | 'calendar' | 'close' | 'grip' | 'refresh' | 'calc' | 'chart' | 'info' | 'swap' | 'share' | 'bag';

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const p: Record<string, ReactNode> = {
    check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
    plus: <path d="M12 5v14M5 12h14" />,
    link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
    more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3.5} />,
    trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
    up: <path d="M6 15l6-6 6 6" />,
    down: <path d="M6 9l6 6 6-6" />,
    timer: <path d="M12 8v5l3 2M9 2h6M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z" />,
    trophy: <path d="M8 4h8v6a4 4 0 0 1-8 0V4zM8 6H4v2a4 4 0 0 0 4 4M16 6h4v2a4 4 0 0 1-4 4M12 14v4M8 21h8" />,
    search: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" />,
    back: <path d="M15 5l-7 7 7 7" />,
    calendar: <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6zM4 10h16M8 2v4M16 2v4" />,
    chevron: <path d="M9 5l7 7-7 7" />,
    close: <path d="M6 6l12 12M18 6L6 18" />,
    chart: <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />,
    info: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01" />,
    calc: <path d="M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8 7h8v3H8zM8.5 14h.01M12 14h.01M15.5 14h.01M8.5 17.5h.01M12 17.5h.01M15.5 17.5h.01" />,
    bag: <path d="M4 9.5h16a1 1 0 0 1 1 1V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7.5a1 1 0 0 1 1-1zM8 9.5V7a3 3 0 0 1 3-3h2a3 3 0 0 1 3 3v2.5M8 9.5V20M16 9.5V20" />,
    grip: <path d="M5 9h14M5 15h14" />,
    swap: <path d="M7 4L3.5 7.5 7 11M3.5 7.5H19M17 13l3.5 3.5L17 20M20.5 16.5H5" />,
    share: <path d="M12 15V3.5M8 7l4-4 4 4M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H16" />,
    refresh: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />,
    play: <path d="M7 4.5v15l12-7.5z" fill="currentColor" />,
    dumbbell: <path d="M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12" />,
    history: <path d="M3 12a9 9 0 1 0 3-6.7M3 4v4h4M12 8v4l3 2" />,
    list: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
    book: <path d="M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2V5zM4 19a2 2 0 0 1 2-2h14" />,
    gear: <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {p[name]}
    </svg>
  );
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** "1 set", "2 sets", "1.5 sets". */
export function plural(n: number, word: string, many = word + 's') {
  const t = Number.isInteger(n) ? String(n) : n.toFixed(1);
  return `${t} ${n === 1 ? word : many}`;
}

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return new Date(iso).toLocaleDateString('en-CA', opts);
}

export function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
}

export function titleCase(s: string) {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function download(filename: string, text: string, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Share sheet on iPhone (Save to Files, AirDrop, Mail); falls back to a download. */
export async function shareOrDownload(filename: string, text: string, type = 'application/json'): Promise<boolean> {
  try {
    const file = new File([text], filename, { type });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return true;
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return false;
  }
  download(filename, text, type);
  return true;
}
