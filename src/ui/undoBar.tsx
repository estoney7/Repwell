import { useEffect, useState } from 'react';
import { runUndo, subscribeUndo, dismissUndo, type UndoOffer } from '../lib/undo';
import { Icon } from './common';

export function UndoBar() {
  const [o, setO] = useState<UndoOffer | null>(null);
  useEffect(() => subscribeUndo(setO), []);
  if (!o) return null;
  return (
    <div className="undo-toast" role="status" key={o.id}>
      <span className="grow">{o.message}</span>
      <button className="link" onClick={() => void runUndo()}>Undo</button>
      <button className="icon-btn" aria-label="Dismiss" onClick={dismissUndo}><Icon name="close" size={18} /></button>
    </div>
  );
}
