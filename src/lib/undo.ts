// One undo offer at a time, shown as a bar above the tab bar.

export interface UndoOffer {
  id: number;
  message: string;
  undo: () => void | Promise<void>;
}

type Listener = (o: UndoOffer | null) => void;
const listeners = new Set<Listener>();
let current: UndoOffer | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;

function emit() {
  listeners.forEach((l) => l(current));
}

export function subscribeUndo(l: Listener) {
  listeners.add(l);
  l(current);
  return () => void listeners.delete(l);
}

/** Offer an undo for a few seconds. A newer offer replaces the older one. */
export function offerUndo(message: string, undo: () => void | Promise<void>, ms = 7000) {
  clearTimeout(timer);
  current = { id: ++seq, message, undo };
  emit();
  timer = setTimeout(dismissUndo, ms);
}

export function dismissUndo() {
  clearTimeout(timer);
  current = null;
  emit();
}

export async function runUndo() {
  const o = current;
  dismissUndo();
  if (o) await o.undo();
}
