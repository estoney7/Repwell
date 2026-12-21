import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { useExercises } from './common';
import { TemplatesScreen } from './templates';
import { ExercisesScreen } from './exercises';

export type LibraryView = 'templates' | 'exercises';

// One tab for what you train from: your templates and the exercise library.
export function LibraryScreen({ view, onView }: { view: LibraryView; onView: (v: LibraryView) => void }) {
  const { all } = useExercises();
  const templateCount = useLiveQuery(() => db.templates.filter((t) => !t.archived).count(), []) ?? 0;
  const seg = (
    <div className="seg sticky-seg" role="tablist">
      <button role="tab" aria-selected={view === 'templates'} className={view === 'templates' ? 'on' : ''} onClick={() => onView('templates')}>
        Templates <span className="seg-count">{templateCount}</span>
      </button>
      <button role="tab" aria-selected={view === 'exercises'} className={view === 'exercises' ? 'on' : ''} onClick={() => onView('exercises')}>
        Exercises <span className="seg-count">{all.filter((e) => !e.archived).length}</span>
      </button>
    </div>
  );
  return view === 'templates' ? <TemplatesScreen title="Library" seg={seg} /> : <ExercisesScreen title="Library" seg={seg} />;
}
