import { useEffect, useRef, useState } from 'react';
import { Icon, Sheet } from './common';

/**
 * Sheet with a short list of names. Press and drag the grip on a row to move it.
 * Saves on Done. Works with touch and with a mouse.
 */
export function ReorderSheet({ title, items, onSave, onClose }: { title: string; items: { id: string; label: string; note?: string }[]; onSave: (ids: string[]) => void; onClose: () => void }) {
  const [order, setOrder] = useState(items.map((i) => i.id));
  const byId = new Map(items.map((i) => [i.id, i]));
  const list = useRef<HTMLOListElement>(null);
  const orderRef = useRef(order);
  orderRef.current = order;

  useEffect(() => {
    const ol = list.current!;
    let drag: { id: string; el: HTMLElement; startY: number; h: number; from: number; to: number; rows: HTMLElement[] } | null = null;
    const y = (e: TouchEvent | MouseEvent) => ('touches' in e ? e.touches[0]?.clientY ?? 0 : e.clientY);
    const start = (e: TouchEvent | MouseEvent) => {
      const grip = (e.target as HTMLElement).closest('.ro-grip');
      if (!grip) return;
      const el = grip.closest('li') as HTMLElement;
      const rows = Array.from(ol.children) as HTMLElement[];
      const from = rows.indexOf(el);
      drag = { id: el.dataset.id!, el, startY: y(e), h: el.getBoundingClientRect().height + 6, from, to: from, rows };
      el.classList.add('lifted');
      e.preventDefault();
    };
    const move = (e: TouchEvent | MouseEvent) => {
      if (!drag) return;
      e.preventDefault();
      const dy = y(e) - drag.startY;
      const { el, h, from, rows } = drag;
      const to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)));
      drag.to = to;
      el.style.transform = `translateY(${dy}px)`;
      rows.forEach((r, i) => {
        if (r === el) return;
        let shift = 0;
        if (from < to && i > from && i <= to) shift = -h;
        if (from > to && i < from && i >= to) shift = h;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const end = () => {
      if (!drag) return;
      const { from, to, rows, el } = drag;
      rows.forEach((r) => (r.style.transform = ''));
      el.classList.remove('lifted');
      drag = null;
      if (from !== to) {
        const next = [...orderRef.current];
        next.splice(to, 0, next.splice(from, 1)[0]);
        setOrder(next);
      }
    };
    ol.addEventListener('touchstart', start, { passive: false });
    ol.addEventListener('touchmove', move, { passive: false });
    ol.addEventListener('touchend', end);
    ol.addEventListener('touchcancel', end);
    ol.addEventListener('mousedown', start);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    return () => {
      ol.removeEventListener('touchstart', start);
      ol.removeEventListener('touchmove', move);
      ol.removeEventListener('touchend', end);
      ol.removeEventListener('touchcancel', end);
      ol.removeEventListener('mousedown', start);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
    };
  }, []);

  return (
    <Sheet
      title={title}
      onClose={onClose}
      actions={<button className="btn small primary" onClick={() => { onSave(order); onClose(); }}>Done</button>}
    >
      <p className="muted small">Press the grip on the right and drag a row up or down.</p>
      <ol className="ro-list" ref={list} data-own-drag="">
        {order.map((id, i) => (
          <li key={id} data-id={id}>
            <span className="ro-num">{i + 1}</span>
            <span className="grow">
              <span className="clamp">{byId.get(id)?.label}</span>
              {byId.get(id)?.note && <span className="muted small"> {byId.get(id)?.note}</span>}
            </span>
            <span className="ro-grip" aria-label="Drag to move"><Icon name="grip" size={22} /></span>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
