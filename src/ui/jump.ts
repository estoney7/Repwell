import { reducedMotion } from './motion';

/** Scrolls the running workout to an exercise, or to one of its sets, clear of the bars at the top and bottom. */
export function jumpTo(entryId: string, setId?: string) {
  const card = document.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entryId)}"]`);
  if (!card) return;
  // The bar's own offset includes the space under the iPhone status bar.
  const bar = document.querySelector('.wo-bar');
  const top = bar ? (parseFloat(getComputedStyle(bar).top) || 0) + bar.getBoundingClientRect().height + 10 : 70;
  let y = card.getBoundingClientRect().top - top;
  const row = setId ? card.querySelector<HTMLElement>(`[data-set="${CSS.escape(setId)}"]`) : null;
  if (row) {
    // The rest timer covers the bottom of the screen; bring a far down set up above it.
    const under = row.getBoundingClientRect().bottom - y - (window.innerHeight - 230);
    if (under > 0) y += under;
  }
  window.scrollBy({ top: y, behavior: reducedMotion() ? 'auto' : 'smooth' });
}

/** Calls back once the page has stopped scrolling. Returns a way to call it off. */
export function whenStill(then: () => void): () => void {
  let y = window.scrollY;
  let still = 0;
  const started = Date.now();
  const id = setInterval(() => {
    still = Math.abs(window.scrollY - y) < 1 ? still + 1 : 0;
    y = window.scrollY;
    if (still < 4 && Date.now() - started < 1500) return;
    clearInterval(id);
    then();
  }, 30);
  return () => clearInterval(id);
}

// "Next" on the rest timer can be tapped from any tab: the workout screen picks it up when it opens.
const EVENT = 'repwell:next-set';
let waiting = false;

export function askForNextSet() {
  waiting = true;
  if (location.hash.replace('#', '') !== 'workout') location.hash = 'workout';
  dispatchEvent(new Event(EVENT));
}

export function onNextSet(go: () => void): () => void {
  const run = () => {
    if (!waiting) return;
    waiting = false;
    go();
  };
  addEventListener(EVENT, run);
  const t = setTimeout(run, 120);
  return () => {
    clearTimeout(t);
    removeEventListener(EVENT, run);
  };
}
