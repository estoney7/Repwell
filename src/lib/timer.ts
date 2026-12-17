// Rest timer that survives the phone locking or the page reloading: it stores the
// end time, not a countdown, and works out what is left from the clock.

import { cancelRestPush, scheduleRestPush } from './push';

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

function load(): TimerState | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return s && s.endAt > Date.now() - 5 * 60_000 ? s : null;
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
  scheduleRestPush(state.endAt);
  emit();
}

export function adjustRest(deltaSec: number) {
  if (!state) return;
  const endAt = Math.max(Date.now(), state.endAt + deltaSec * 1000);
  state = { ...state, endAt, totalSec: Math.max(1, state.totalSec + deltaSec) };
  firedFor = null;
  scheduleRestPush(endAt);
  emit();
}

export function stopRest() {
  // Only cancel a rest still running; a finished one has already alerted.
  if (state && state.endAt > Date.now()) cancelRestPush();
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
    if (sound) beep();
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

