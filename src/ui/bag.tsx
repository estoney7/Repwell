import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { addOwnItem, bagNeeds, editBag, EMPTY_BAG, KNOWN_GEAR, setPick, toggleKnown, type BagNeed } from '../lib/bag';
import { offerUndo } from '../lib/undo';
import type { Template, Workout } from '../lib/types';
import { exerciseName, Icon, Sheet, useExercises, useSettings } from './common';
import { shortName, splitTitle, WorkoutName } from './home';

const names = (needs: BagNeed[]) => needs.filter((n) => n.on).map((n) => n.item.name).join(', ');

/** On the Today card, above Start: what to take from your bag for this day. */
export function BagLine({ t }: { t: Template }) {
  const { bag } = useSettings();
  const { byId } = useExercises();
  const [open, setOpen] = useState(false);
  // Closed without picking anything: no more reminders here. Settings still has it.
  if (bag && !bag.items.length && !open) return null;
  const list = bag ? names(bagNeeds(bag, t.id, t.items, byId)) : '';
  return (
    <>
      <button className="bag-line" onClick={() => setOpen(true)}>
        <Icon name="bag" size={20} />
        <span className="grow">
          {bag?.items.length ? <><span className="bag-lead">From your bag: </span>{list ? <strong>{list}</strong> : 'nothing today'}</> : 'Set up your gym bag, and see what to grab for each workout'}
        </span>
        <Icon name="chevron" size={16} />
      </button>
      {open && <BagSheet t={t} onClose={() => setOpen(false)} />}
    </>
  );
}

const SEEN = 'repwell.bagSeen';

/** At the top of a running workout until you tap Got it. */
export function BagStrip({ w }: { w: Workout }) {
  const { bag } = useSettings();
  const { byId } = useExercises();
  const [seen, setSeen] = useState(() => localStorage.getItem(SEEN));
  const list = bag ? names(bagNeeds(bag, w.templateId, w.entries, byId)) : '';
  if (!list || seen === w.id) return null;
  return (
    <div className="bag-strip">
      <Icon name="bag" size={20} />
      <span className="grow"><span className="bag-lead">From your bag: </span><strong>{list}</strong></span>
      <button className="btn small" onClick={() => { localStorage.setItem(SEEN, w.id); setSeen(w.id); }}>Got it</button>
    </div>
  );
}

/** Settings: the bag, and what every workout needs from it. */
export function BagSection() {
  const { bag } = useSettings();
  const [open, setOpen] = useState(false);
  return (
    <>
      <h3>Gym bag</h3>
      <div className="card">
        <p className="small muted">{bag?.items.length ? bag.items.map((x) => x.name).join(', ') : 'Tick what you carry, and each workout shows what to grab before you start.'}</p>
        <button className="btn block" onClick={() => setOpen(true)}>{bag?.items.length ? 'Edit your bag' : 'Set up your bag'}</button>
      </div>
      {open && <BagSheet onClose={() => setOpen(false)} />}
    </>
  );
}

/** One workout's list with a switch for each item, or the whole bag with every workout. */
function BagSheet({ t, onClose }: { t?: Template; onClose: () => void }) {
  const { bag } = useSettings();
  const [whole, setWhole] = useState(!t || !bag?.items.length);
  const close = () => {
    if (!bag) void editBag(() => undefined);
    onClose();
  };
  return (
    <Sheet tall={whole} title={whole ? 'Gym bag' : 'From your bag'} onClose={close}>
      {whole || !t ? <WholeBag /> : <OneWorkout t={t} onWhole={() => setWhole(true)} />}
    </Sheet>
  );
}

function OneWorkout({ t, onWhole }: { t: Template; onWhole: () => void }) {
  const { bag = EMPTY_BAG } = useSettings();
  const { byId } = useExercises();
  const why = (n: BagNeed) => (n.forIds.length ? `For ${n.forIds.map((id) => exerciseName(byId, id)).join(', ')}` : n.always ? 'Every workout' : n.on ? 'Added by you' : null);
  return (
    <>
      <WorkoutName className="bag-for" name={shortName(t)} />
      <div className="form bag-list">
        {bagNeeds(bag, t.id, t.items, byId).map((n) => (
          <label key={n.item.id} className="inline">
            <span className="bag-item">
              {n.item.name}
              {why(n) && <span className="muted small">{why(n)}</span>}
            </span>
            <input type="checkbox" checked={n.on} onChange={(e) => void setPick(t.id, n.item.id, e.target.checked)} />
          </label>
        ))}
      </div>
      <button className="btn block" onClick={onWhole}>Edit bag and other workouts</button>
    </>
  );
}

function WholeBag() {
  const { bag = EMPTY_BAG } = useSettings();
  const { byId } = useExercises();
  const [text, setText] = useState('');
  const templates = (useLiveQuery(() => db.templates.toArray(), []) ?? [])
    .filter((x) => !x.archived)
    .sort((a, b) => (a.program ?? '~').localeCompare(b.program ?? '~') || (a.programOrder ?? 0) - (b.programOrder ?? 0) || a.name.localeCompare(b.name));
  const has = (id: string) => bag.items.some((x) => x.id === id);
  const own = bag.items.filter((x) => !KNOWN_GEAR.some((k) => k.id === x.id));
  const add = async () => {
    await addOwnItem(text);
    setText('');
  };
  const removeOwn = async (id: string, name: string) => {
    const at = bag.items.findIndex((x) => x.id === id);
    await editBag((b) => void (b.items = b.items.filter((x) => x.id !== id)));
    offerUndo(`${name} removed`, () => editBag((b) => void (b.items.some((x) => x.id === id) || b.items.splice(at, 0, { id, name }))));
  };
  return (
    <>
      <h3 className="bag-h">What do you carry?</h3>
      <div className="chips wrap">
        {KNOWN_GEAR.map((k) => (
          <button key={k.id} className={`chip ${has(k.id) ? 'on' : ''}`} aria-pressed={has(k.id)} onClick={() => void toggleKnown(k.id)}>{k.name}</button>
        ))}
        {own.map((x) => (
          <button key={x.id} className="chip on" aria-label={`Remove ${x.name}`} onClick={() => void removeOwn(x.id, x.name)}>
            {x.name} <Icon name="close" size={12} />
          </button>
        ))}
      </div>
      <form className="bag-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input aria-label="Something else you carry" placeholder="Something else" maxLength={40} enterKeyHint="done" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn" disabled={!text.trim()}>Add</button>
      </form>
      {bag.items.length > 0 && templates.length > 0 && (
        <>
          <h3>What each workout needs</h3>
          <p className="muted small">Filled in from the exercises. Tap an item to turn it on or off for that workout.</p>
          {templates.map((t) => (
            <div key={t.id} className="bag-day">
              <div className="bag-day-name">
                {t.program && t.programOrder ? <span className="order">{t.programOrder}</span> : null}
                <WorkoutName name={shortName(t)} />
              </div>
              <div className="chips wrap" role="group" aria-label={splitTitle(shortName(t)).main}>
                {bagNeeds(bag, t.id, t.items, byId).map((n) => (
                  <button key={n.item.id} className={`chip ${n.on ? 'on' : ''}`} aria-pressed={n.on} onClick={() => void setPick(t.id, n.item.id, !n.on)}>{n.item.name}</button>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}
