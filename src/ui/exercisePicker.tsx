import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { normaliseName } from '../lib/library';
import { Icon, Sheet, titleCase, useExercises } from './common';
import { CustomExerciseForm } from './exercises';
import { useActiveGym } from './gyms';

export const MUSCLES = ['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms', 'glutes', 'hamstrings', 'lats', 'lower back', 'middle back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps'];
export const EQUIPMENT = ['barbell', 'dumbbell', 'cable', 'machine', 'body only', 'kettlebells', 'bands', 'e-z curl bar', 'medicine ball', 'exercise ball', 'foam roll', 'other'];

export function useRecentExerciseIds(limit = 30): string[] {
  return (
    useLiveQuery(async () => {
      const ws = await db.workouts.orderBy('startedAt').reverse().limit(40).toArray();
      const seen: string[] = [];
      for (const w of ws) for (const e of w.entries) if (!seen.includes(e.exerciseId)) seen.push(e.exerciseId);
      return seen.slice(0, limit);
    }, []) ?? []
  );
}

export function searchExercises<T extends { name: string; primaryMuscles: string[]; equipment: string; archived?: boolean }>(
  list: T[],
  query: string,
  muscle: string,
  equipment = ''
): T[] {
  const q = normaliseName(query);
  const words = q.split(' ').filter(Boolean);
  const out = list.filter((e) => {
    if (e.archived) return false;
    if (muscle && !e.primaryMuscles.includes(muscle)) return false;
    if (equipment && e.equipment !== equipment) return false;
    if (!words.length) return true;
    const n = normaliseName(e.name);
    return words.every((w) => n.includes(w));
  });
  if (!words.length) return out;
  // Best matches first: exact name, then name starting with the query, then the phrase anywhere.
  const score = (name: string) => {
    const n = normaliseName(name);
    return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(q) ? 2 : 3;
  };
  return out.map((e) => [score(e.name), e] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}

export function ExercisePicker({ title = 'Add exercises', onPick, onClose, single = false }: { title?: string; onPick: (ids: string[]) => void; onClose: () => void; single?: boolean }) {
  const { all, byId } = useExercises();
  const recent = useRecentExerciseIds();
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const gym = useActiveGym();
  const [gymOnly, setGymOnly] = useState(true);
  const limitToGym = !!gym && gym.equipment.length > 0 && gymOnly;

  const results = useMemo(() => {
    const r = searchExercises(all, q, muscle).filter((e) => !limitToGym || e.source === 'custom' || gym!.equipment.includes(e.equipment));
    const rank = (id: string) => {
      const i = recent.indexOf(id);
      return i === -1 ? 1000 : i;
    };
    if (q.trim()) return r.slice(0, 150);
    return r.sort((a, b) => rank(a.id) - rank(b.id) || (a.source === b.source ? 0 : a.source === 'custom' ? -1 : 1) || a.name.localeCompare(b.name)).slice(0, 150);
  }, [all, q, muscle, recent, limitToGym, gym]);

  const toggle = (id: string) => {
    if (single) {
      onPick([id]);
      return;
    }
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };

  if (creating)
    return (
      <Sheet title="New exercise" onClose={() => setCreating(false)}>
        <CustomExerciseForm
          initialName={q}
          onSaved={(ex) => {
            setCreating(false);
            if (single) onPick([ex.id]);
            else setPicked((p) => [...p, ex.id]);
          }}
        />
      </Sheet>
    );

  return (
    <Sheet
      tall
      title={title}
      onClose={onClose}
      actions={
        !single && (
          <button className="btn small primary" disabled={!picked.length} onClick={() => onPick(picked)}>
            Add {picked.length || ''}
          </button>
        )
      }
    >
      <div className="search">
        <Icon name="search" size={18} />
        <input autoFocus type="search" placeholder="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="chips">
        <button className={`chip ${!muscle ? 'on' : ''}`} onClick={() => setMuscle('')}>All</button>
        {MUSCLES.map((m) => (
          <button key={m} className={`chip ${muscle === m ? 'on' : ''}`} onClick={() => setMuscle(muscle === m ? '' : m)}>
            {titleCase(m)}
          </button>
        ))}
      </div>
      {gym && gym.equipment.length > 0 && (
        <label className="inline small">
          Only equipment at {gym.name}
          <input type="checkbox" checked={gymOnly} onChange={(e) => setGymOnly(e.target.checked)} />
        </label>
      )}
      {picked.length > 0 && !single && (
        <p className="muted small">Selected, in order: {picked.map((id) => byId.get(id)?.name).join(', ')}</p>
      )}
      <ul className="list">
        {results.map((e) => {
          const n = picked.indexOf(e.id);
          return (
            <li key={e.id}>
              <button className={`row ${n >= 0 ? 'selected' : ''}`} onClick={() => toggle(e.id)}>
                <div className="grow">
                  <div>{e.name}</div>
                  <div className="muted small">
                    {titleCase(e.primaryMuscles.join(', ') || 'other')} · {titleCase(e.equipment)}
                    {e.source === 'custom' ? ' · Custom' : ''}
                    {recent.includes(e.id) ? ' · Recent' : ''}
                  </div>
                </div>
                {n >= 0 && <span className="badge">{n + 1}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <button className="btn block" onClick={() => setCreating(true)}>
        Create custom exercise{q ? ` "${q}"` : ''}
      </button>
    </Sheet>
  );
}
