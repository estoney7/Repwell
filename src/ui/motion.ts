import { useLayoutEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';

/** True when the phone asks for less motion (Settings, Accessibility, Motion, Reduce Motion). */
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Smooth slides when a list changes order (reorder, swap, remove). Children marked
 * data-flip="<key>" are measured after each change of `order`; any that moved glide from
 * where they were to where they are now. A child with a new key slides in. Positions are
 * measured within the list, so scrolling never counts as a move. Off with Reduce Motion.
 */
export function useFlip(list: RefObject<HTMLElement>, order: string) {
  const prev = useRef<{ order: string; tops: Map<string, number> } | null>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const tops = new Map<string, number>();
    const nodes = [...el.querySelectorAll<HTMLElement>(':scope > [data-flip]')];
    for (const n of nodes) tops.set(n.dataset.flip!, n.offsetTop);
    const before = prev.current;
    prev.current = { order, tops };
    if (!before || before.order === order || reducedMotion()) return;
    for (const n of nodes) {
      const key = n.dataset.flip!;
      const was = before.tops.get(key);
      if (was == null) {
        n.animate?.([{ opacity: 0, transform: 'translateX(28px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
        continue;
      }
      const dy = was - tops.get(key)!;
      if (Math.abs(dy) < 2) continue;
      n.animate?.([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  });
}

/**
 * Makes a change that resizes cards without moving what is being looked at: the first card on
 * screen (or `hold`) stays where it is by scrolling the same amount, since Safari does not do
 * that by itself. Cards that still end up somewhere else glide there.
 */
export function keepInPlace(list: HTMLElement | null, change: () => void, { hold, glide = true }: { hold?: string; glide?: boolean } = {}) {
  const tops = () => new Map([...(list?.querySelectorAll<HTMLElement>(':scope > [data-flip]') ?? [])].map((n) => [n.dataset.flip!, { n, box: n.getBoundingClientRect() }]));
  const before = tops();
  flushSync(change);
  const after = tops();
  const bar = document.querySelector('.wo-bar')?.getBoundingClientRect().bottom ?? 0;
  const resized = (k: string) => after.get(k)?.n !== before.get(k)?.n;
  const anchor = hold ?? [...before].find(([k, { box }]) => box.bottom > bar + 8 && after.has(k) && !resized(k))?.[0];
  const from = anchor && before.get(anchor);
  const to = anchor && after.get(anchor);
  if (from && to) window.scrollBy({ top: to.box.top - from.box.top, behavior: 'instant' });
  if (!glide || reducedMotion()) return;
  for (const [k, { n }] of after) {
    const was = before.get(k)?.box.top;
    const dy = was == null ? 0 : was - n.getBoundingClientRect().top;
    if (Math.abs(dy) >= 2) n.animate?.([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}
