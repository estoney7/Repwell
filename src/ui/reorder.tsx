import { useEffect, useRef, useState, type RefObject } from 'react';
import { Icon, Sheet } from './common';

/**
 * Drag to reorder the direct children of a list. Press a `.ro-grip` inside a row and
 * move it; rows can be different heights. Near the top or bottom edge of the scroll
 * area the list scrolls along. Works with touch and with a mouse.
 */
export function useDragReorder(list: RefObject<HTMLElement>, onMove: (from: number, to: number) => void) {
  const cb = useRef(onMove);
  cb.current = onMove;
  useEffect(() => {
    const ol = list.current;
    if (!ol) return;
    type Drag = { el: HTMLElement; rows: HTMLElement[]; mids: number[]; from: number; to: number; startY: number; y: number; h: number; scroller: HTMLElement | null; startScroll: number; raf: number };
    let drag: Drag | null = null;
    const pointY = (e: TouchEvent | MouseEvent) => ('touches' in e ? e.touches[0]?.clientY ?? 0 : e.clientY);
    const scrollTop = (d: Drag) => d.scroller?.scrollTop ?? window.scrollY;

    const layout = () => {
      if (!drag) return;
      const d = drag;
      const dy = d.y - d.startY + (scrollTop(d) - d.startScroll);
      const center = d.mids[d.from] + dy;
      let to = d.from;
      d.mids.forEach((m, i) => {
        if (i < d.from && center < m) to = Math.min(to, i);
        if (i > d.from && center > m) to = Math.max(to, i);
      });
      d.to = to;
      d.el.style.transform = `translateY(${dy}px)`;
      d.rows.forEach((r, i) => {
        if (r === d.el) return;
        let shift = 0;
        if (d.from < to && i > d.from && i <= to) shift = -d.h;
        if (d.from > to && i < d.from && i >= to) shift = d.h;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const edgeScroll = () => {
      if (!drag) return;
      const d = drag;
      const box = d.scroller ? d.scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const edge = 70;
      // Only scroll toward the edge the finger has moved to, not because the row started there.
      const v =
        d.y < box.top + edge && d.y < d.startY - 10
          ? -Math.ceil((box.top + edge - d.y) / 6)
          : d.y > box.bottom - edge && d.y > d.startY + 10
            ? Math.ceil((d.y - (box.bottom - edge)) / 6)
            : 0;
      if (v) {
        if (d.scroller) d.scroller.scrollTop += v;
        else window.scrollBy(0, v);
        layout();
      }
      d.raf = requestAnimationFrame(edgeScroll);
    };
    const start = (e: TouchEvent | MouseEvent) => {
      const grip = (e.target as HTMLElement).closest('.ro-grip');
      if (!grip || !ol.contains(grip)) return;
      const rows = Array.from(ol.children) as HTMLElement[];
      const el = rows.find((r) => r.contains(grip));
      if (!el) return;
      e.preventDefault();
      const rects = rows.map((r) => r.getBoundingClientRect());
      const gap = rects.length > 1 ? Math.max(0, rects[1].top - rects[0].bottom) : 0;
      const from = rows.indexOf(el);
      const scroller = el.closest('.sheet-body') as HTMLElement | null;
      drag = { el, rows, mids: rects.map((r) => r.top + r.height / 2), from, to: from, startY: pointY(e), y: pointY(e), h: rects[from].height + gap, scroller, startScroll: 0, raf: 0 };
      drag.startScroll = scrollTop(drag);
      el.classList.add('lifted');
      ol.classList.add('dragging');
      drag.raf = requestAnimationFrame(edgeScroll);
    };
    const move = (e: TouchEvent | MouseEvent) => {
      if (!drag) return;
      e.preventDefault();
      drag.y = pointY(e);
      layout();
    };
    const end = () => {
      if (!drag) return;
      const { from, to, rows, el, raf } = drag;
      cancelAnimationFrame(raf);
      drag = null;
      rows.forEach((r) => {
        r.style.transition = 'none';
        r.style.transform = '';
      });
      el.classList.remove('lifted');
      ol.classList.remove('dragging');
      if (from !== to) cb.current(from, to);
      requestAnimationFrame(() => rows.forEach((r) => (r.style.transition = '')));
    };
    ol.addEventListener('touchstart', start, { passive: false });
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    ol.addEventListener('mousedown', start);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    return () => {
      ol.removeEventListener('touchstart', start);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
      ol.removeEventListener('mousedown', start);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
    };
  }, [list]);
}

/** Moves one item of an array, returning a new array. */
export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  const next = [...arr];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

/** Sheet with a short list of names; drag the grip on a row to move it. Saves on Done. */
export function ReorderSheet({ title, items, onSave, onClose }: { title: string; items: { id: string; label: string; note?: string }[]; onSave: (ids: string[]) => void; onClose: () => void }) {
  const [order, setOrder] = useState(items.map((i) => i.id));
  const byId = new Map(items.map((i) => [i.id, i]));
  const list = useRef<HTMLOListElement>(null);
  useDragReorder(list, (from, to) => setOrder((o) => moveItem(o, from, to)));
  return (
    <Sheet
      title={title}
      onClose={onClose}
      actions={<button className="btn small primary" onClick={() => { onSave(order); onClose(); }}>Done</button>}
    >
      <p className="muted small">Press the grip on the right and drag a row up or down.</p>
      <ol className="ro-list" ref={list}>
        {order.map((id, i) => (
          <li key={id}>
            <span className="ro-num">{i + 1}</span>
            <span className="grow">
              <span className="clamp">{byId.get(id)?.label}</span>
              {byId.get(id)?.note && <span className="muted small"> {byId.get(id)?.note}</span>}
            </span>
            <span className="ro-grip" data-own-drag="" aria-label="Drag to move"><Icon name="grip" size={22} /></span>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
