import { useLayoutEffect, useRef, type RefObject } from 'react';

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
