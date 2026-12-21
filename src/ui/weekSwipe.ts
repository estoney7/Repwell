import { useEffect, useRef } from 'react';
import { reducedMotion } from './motion';

/**
 * Follow a sideways finger on `ref`'s first child and slide to the next or previous page.
 * `step(+1)` is called for a swipe to the left (later), `step(-1)` for a swipe to the right (earlier).
 * `can(dir)` says whether that page exists; past the end the content only stretches a little and springs back.
 * Up and down drags are left alone so the page still scrolls.
 */
export function useSwipePages(step: (dir: 1 | -1) => void, can: (dir: 1 | -1) => boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef({ step, can });
  latest.current = { step, can };

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const slide = () => box.firstElementChild as HTMLElement | null;
    let start: { x: number; y: number; t: number } | undefined;
    let axis: 'x' | 'y' | undefined;
    let dx = 0;
    let busy = false;

    const place = (x: number, ms = 0) => {
      const el = slide();
      if (!el) return;
      el.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.8,.2,1), opacity ${ms}ms` : 'none';
      el.style.transform = x ? `translateX(${x}px)` : '';
      el.style.opacity = '';
    };

    const onStart = (e: TouchEvent) => {
      if (busy || e.touches.length !== 1) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
      axis = undefined;
      dx = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const x = e.touches[0].clientX - start.x;
      const y = e.touches[0].clientY - start.y;
      if (!axis) {
        if (Math.abs(x) < 8 && Math.abs(y) < 8) return;
        axis = Math.abs(x) > Math.abs(y) ? 'x' : 'y';
      }
      if (axis !== 'x') return;
      e.preventDefault();
      dx = x;
      const dir: 1 | -1 = dx < 0 ? 1 : -1;
      place(latest.current.can(dir) ? dx : dx / 4);
    };
    const onEnd = () => {
      if (!start) return;
      const fast = Math.abs(dx) > 30 && Date.now() - start.t < 250;
      const wasX = axis === 'x';
      start = undefined;
      axis = undefined;
      if (!wasX) return;
      const dir: 1 | -1 = dx < 0 ? 1 : -1;
      const width = box.clientWidth || 320;
      if ((Math.abs(dx) > width * 0.22 || fast) && latest.current.can(dir)) {
        if (reducedMotion()) {
          place(0);
          latest.current.step(dir);
          return;
        }
        busy = true;
        place(-dir * width, 160);
        window.setTimeout(() => {
          latest.current.step(dir);
          // Let React draw the new week, then bring it in from the other side.
          requestAnimationFrame(() => {
            place(dir * width * 0.6);
            const el = slide();
            if (el) el.style.opacity = '0';
            void el?.offsetWidth;
            place(0, 200);
            window.setTimeout(() => (busy = false), 200);
          });
        }, 160);
      } else {
        place(0, 200);
      }
      dx = 0;
    };

    box.addEventListener('touchstart', onStart, { passive: true });
    box.addEventListener('touchmove', onMove, { passive: false });
    box.addEventListener('touchend', onEnd);
    box.addEventListener('touchcancel', onEnd);
    return () => {
      box.removeEventListener('touchstart', onStart);
      box.removeEventListener('touchmove', onMove);
      box.removeEventListener('touchend', onEnd);
      box.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  return ref;
}
