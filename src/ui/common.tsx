import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Exercise, Settings } from '../lib/types';
import { DEFAULT_SETTINGS } from '../lib/types';

export const SettingsContext = createContext<Settings>(DEFAULT_SETTINGS);
export const useSettings = () => useContext(SettingsContext);

export const ExercisesContext = createContext<{ all: Exercise[]; byId: Map<string, Exercise> }>({ all: [], byId: new Map() });
export const useExercises = () => useContext(ExercisesContext);

export function exerciseName(byId: Map<string, Exercise>, id: string) {
  return byId.get(id)?.name ?? 'Unknown exercise';
}

let sheetDepth = 0;

export function Sheet({ title, onClose, children, actions }: { title: string; onClose: () => void; children: ReactNode; actions?: ReactNode }) {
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
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <button className="link" onClick={onClose}>Close</button>
          <h2>{title}</h2>
          <div className="sheet-actions">{actions}</div>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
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
  className = ''
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  label: string;
  step?: string;
  className?: string;
}) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value == null ? '' : String(value));
  }, [value]);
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

export type IconName = 'check' | 'plus' | 'link' | 'more' | 'trash' | 'up' | 'down' | 'timer' | 'trophy' | 'search' | 'back' | 'dumbbell' | 'history' | 'list' | 'book' | 'gear' | 'chevron' | 'play' | 'calendar';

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
