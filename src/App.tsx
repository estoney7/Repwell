import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSettings, requestPersistentStorage } from './lib/db';
import { loadLibrary } from './lib/library';
import type { Exercise } from './lib/types';
import { DEFAULT_SETTINGS } from './lib/types';
import { ExercisesContext, SettingsContext } from './ui/common';
import { WorkoutScreen } from './ui/workout';
import { HistoryScreen } from './ui/history';
import { TemplatesScreen } from './ui/templates';
import { ExercisesScreen } from './ui/exercises';
import { SettingsScreen } from './ui/settings';
import { RestTimerBar } from './ui/restTimer';

const TABS = [
  { id: 'workout', label: 'Workout' },
  { id: 'history', label: 'History' },
  { id: 'templates', label: 'Templates' },
  { id: 'exercises', label: 'Exercises' },
  { id: 'settings', label: 'Settings' }
] as const;
type Tab = (typeof TABS)[number]['id'];

function tabFromHash(): Tab {
  const h = location.hash.replace('#', '');
  return (TABS.find((t) => t.id === h)?.id ?? 'workout') as Tab;
}

export function App() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const settings = useLiveQuery(() => getSettings(), []) ?? DEFAULT_SETTINGS;
  const custom = useLiveQuery(() => db.customExercises.toArray(), []);
  const [library, setLibrary] = useState<Exercise[]>([]);

  useEffect(() => {
    void loadLibrary().then(setLibrary);
    void requestPersistentStorage();
    const onHash = () => setTab(tabFromHash());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const exercises = useMemo(() => {
    const all = [...(custom ?? []), ...library];
    return { all, byId: new Map(all.map((e) => [e.id, e])) };
  }, [custom, library]);

  const go = (t: Tab) => {
    history.replaceState(null, '', `#${t}`);
    setTab(t);
    scrollTo(0, 0);
  };

  return (
    <SettingsContext.Provider value={settings}>
      <ExercisesContext.Provider value={exercises}>
        <main className="app">
          {tab === 'workout' && <WorkoutScreen />}
          {tab === 'history' && <HistoryScreen />}
          {tab === 'templates' && <TemplatesScreen />}
          {tab === 'exercises' && <ExercisesScreen />}
          {tab === 'settings' && <SettingsScreen />}
        </main>
        <RestTimerBar />
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      </ExercisesContext.Provider>
    </SettingsContext.Provider>
  );
}
