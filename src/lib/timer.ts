// Rest timer that survives the phone locking or the page reloading: it stores the
// end time, not a countdown, and works out what is left from the clock.

const KEY = 'repwell.restTimer';

export interface TimerState {
  endAt: number;
  totalSec: number;
  label: string;
}

type Listener = (s: TimerState | null) => void;
const listeners = new Set<Listener>();
let state: TimerState | null = load();
let audio: AudioContext | null = null;
let firedFor: number | null = null;
// Optional locked screen alert: an audio file of silence that ends in beeps, played
// through a normal audio element. iOS may keep that playing when the screen locks,
// which it never does for timers or Web Audio. Not guaranteed; see Settings.
let lockAudio: HTMLAudioElement | null = null;
let lockUrl: string | null = null;
let lockOn = false;
export function setLockAlert(on: boolean) {
  lockOn = on;
  if (!on) stopLockAudio();
}

function load(): TimerState | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return s && s.endAt > Date.now() - 60_000 ? s : null;
  } catch {
    return null;
  }
}

function emit() {
  try {
    if (state) localStorage.setItem(KEY, JSON.stringify(state));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l(state));
}

export function subscribe(l: Listener) {
  listeners.add(l);
  l(state);
  return () => {
    listeners.delete(l);
  };
}

export function getTimer() {
  return state;
}

/** Call from a tap handler: iOS only allows sound after a user gesture. */
export function unlockAudio() {
  try {
    audio ??= new (window.AudioContext || (window as any).webkitAudioContext)();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    audio = null;
  }
}

export function startRest(totalSec: number, label = 'Rest') {
  if (totalSec <= 0) return;
  state = { endAt: Date.now() + totalSec * 1000, totalSec, label };
  firedFor = null;
  playLockAudio();
  emit();
}

export function adjustRest(deltaSec: number) {
  if (!state) return;
  const endAt = Math.max(Date.now(), state.endAt + deltaSec * 1000);
  state = { ...state, endAt, totalSec: Math.max(1, state.totalSec + deltaSec) };
  firedFor = null;
  playLockAudio();
  emit();
}

export function stopRest() {
  stopLockAudio();
  state = null;
  emit();
}

export function remainingSec(s = state): number {
  return s ? Math.max(0, (s.endAt - Date.now()) / 1000) : 0;
}

/** Called every tick; plays the alert once when the timer reaches zero. */
export function checkDone(sound: boolean): boolean {
  if (!state || remainingSec() > 0) return false;
  if (firedFor !== state.endAt) {
    firedFor = state.endAt;
    // The audio file already beeps on its own when it is playing.
    if (sound && !(lockAudio && !lockAudio.paused)) beep();
    try {
      navigator.vibrate?.([200, 100, 200]);
    } catch {
      /* not supported */
    }
  }
  return true;
}

function beep() {
  if (!audio) return;
  const t = audio.currentTime;
  [0, 0.25, 0.5].forEach((offset) => {
    const o = audio!.createOscillator();
    const g = audio!.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t + offset);
    g.gain.exponentialRampToValueAtTime(0.4, t + offset + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + offset + 0.18);
    o.connect(g).connect(audio!.destination);
    o.start(t + offset);
    o.stop(t + offset + 0.2);
  });
}

/** 8 kHz mono WAV: silence for `silenceSec`, then 3 short beeps. */
export function restWav(silenceSec: number): Blob {
  const rate = 8000;
  const beepLen = Math.round(0.18 * rate);
  const gap = Math.round(0.07 * rate);
  const silent = Math.max(0, Math.round(silenceSec * rate));
  const n = silent + 3 * (beepLen + gap);
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const str = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  str(36, 'data'); v.setUint32(40, n, true);
  const data = new Uint8Array(buf, 44);
  data.fill(128);
  for (let b = 0; b < 3; b++) {
    const start = silent + b * (beepLen + gap);
    for (let i = 0; i < beepLen; i++) {
      const env = Math.min(1, i / 80, (beepLen - i) / 80);
      data[start + i] = 128 + Math.round(100 * env * Math.sin((2 * Math.PI * 880 * i) / rate));
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}

function playLockAudio() {
  if (!lockOn || !state) return;
  try {
    stopLockAudio();
    lockUrl = URL.createObjectURL(restWav(remainingSec()));
    lockAudio ??= new Audio();
    lockAudio.src = lockUrl;
    void lockAudio.play().catch(() => undefined);
    const ms = (navigator as any).mediaSession;
    if (ms && 'MediaMetadata' in window) ms.metadata = new (window as any).MediaMetadata({ title: `Rest · ${state.label}`, artist: 'Repwell' });
  } catch {
    /* not supported */
  }
}

function stopLockAudio() {
  if (lockAudio) {
    lockAudio.pause();
    lockAudio.removeAttribute('src');
  }
  if (lockUrl) URL.revokeObjectURL(lockUrl);
  lockUrl = null;
}
