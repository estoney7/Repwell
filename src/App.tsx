import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSettings, requestPersistentStorage } from './lib/db';
import { loadLibrary } from './lib/library';
import { cloudDaily } from './lib/cloud';
import { savePhotosSoon } from './lib/photos';
import type { Exercise } from './lib/types';
import { DEFAULT_SETTINGS } from './lib/types';
import { ExercisesContext, Icon, SettingsContext, type IconName } from './ui/common';
import { WorkoutScreen } from './ui/workout';
import { ProgressScreen } from './ui/progressTab';
import { runMigrations } from './lib/migrations';
import { LibraryScreen, type LibraryView } from './ui/library';
import { bgValue, SettingsScreen } from './ui/settings';
import { applyAccent } from './lib/theme';
import { RestTimerBar } from './ui/restTimer';
import { UndoBar } from './ui/undoBar';
import { runningWorkout } from './lib/workouts';

const TABS = [
  { id: 'workout', label: 'Workout', icon: 'dumbbell' },
  { id: 'progress', label: 'Progress', icon: 'chart' },
  { id: 'library', label: 'Library', icon: 'book' },
  { id: 'settings', label: 'Settings', icon: 'gear' }
] as const satisfies readonly { id: string; label: string; icon: IconName }[];
type Tab = (typeof TABS)[number]['id'];

// Templates and Exercises share the Library tab. Old links (#templates, #exercises) still work
// and open the matching side.
function tabFromHash(): Tab {
  const h = location.hash.replace('#', '').replace(/^history$/, 'progress').replace(/^(templates|exercises)$/, 'library');
  return (TABS.find((t) => t.id === h)?.id ?? 'workout') as Tab;
}

function libViewFromHash(): LibraryView | null {
  const h = location.hash.replace('#', '');
  return h === 'templates' || h === 'exercises' ? h : null;
}

const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);

export function App() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [libView, setLibView] = useState<LibraryView>(() => libViewFromHash() ?? ((sessionStorage.getItem('repwell.libraryView') as LibraryView) || 'templates'));
  const chooseLibView = (v: LibraryView) => {
    setLibView(v);
    sessionStorage.setItem('repwell.libraryView', v);
    window.scrollTo(0, 0);
  };
  const settings = useLiveQuery(() => getSettings(), []) ?? DEFAULT_SETTINGS;
  useEffect(() => applyAccent(settings.accent, settings.theme), [settings.accent, settings.theme]);
  const custom = useLiveQuery(() => db.customExercises.toArray(), []);
  const running = useLiveQuery(async () => !!(await runningWorkout()), []);
  const [library, setLibrary] = useState<Exercise[]>([]);

  useEffect(() => {
    void loadLibrary().then(setLibrary);
    void requestPersistentStorage();
    void runMigrations();
    cloudDaily();
    const stopPhotos = savePhotosSoon();
    const onVis = () => {
      if (document.visibilityState === 'visible') cloudDaily();
      // Leaving the app mid edit: save and close the field, so iPhone does not reopen
      // with a stale typing session (and its "Undo Typing" prompt).
      else if (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
    };
    document.addEventListener('visibilitychange', onVis);
    // Hide the tab bar while typing so it does not sit on top of the iPhone keyboard.
    const isField = (e: Event) => e.target instanceof HTMLElement && e.target.matches('input:not([type=checkbox]):not([type=file]), textarea');
    const onIn = (e: Event) => isField(e) && document.body.classList.add('typing');
    // Bring the tab bar back a moment after typing ends, so a tap on a button just above it
    // is not caught by the bar appearing under the finger.
    let outTimer = 0;
    const onOut = (e: Event) => {
      if (!isField(e)) return;
      clearTimeout(outTimer);
      outTimer = window.setTimeout(() => {
        if (!(document.activeElement instanceof HTMLElement && document.activeElement.matches('input:not([type=checkbox]):not([type=file]), textarea'))) document.body.classList.remove('typing');
      }, 350);
    };
    // Something is scrolled under the clock: only then does the page need a band behind it.
    const onScroll = () => document.documentElement.classList.toggle('scrolled', scrollY > 2);
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('focusin', onIn);
    addEventListener('focusout', onOut);
    const onHash = () => {
      setTab(tabFromHash());
      const v = libViewFromHash();
      if (v) {
        setLibView(v);
        sessionStorage.setItem('repwell.libraryView', v);
      }
    };
    addEventListener('hashchange', onHash);
    return () => {
      stopPhotos();
      removeEventListener('hashchange', onHash);
      document.removeEventListener('visibilitychange', onVis);
      removeEventListener('scroll', onScroll);
      removeEventListener('focusin', onIn);
      removeEventListener('focusout', onOut);
    };
  }, []);

  const exercises = useMemo(() => {
    const libById = new Map(library.map((e) => [e.id, e]));
    // Custom exercises linked to a library one borrow its photos and steps when they have none.
    const linked = (custom ?? []).map((c) => {
      const base = c.baseId ? libById.get(c.baseId) : undefined;
      if (!base) return c;
      return { ...c, images: c.images.length ? c.images : base.images, instructions: c.instructions.length ? c.instructions : base.instructions };
    });
    const all = [...linked, ...library];
    return { all, byId: new Map(all.map((e) => [e.id, e])) };
  }, [custom, library]);

  const go = (t: Tab) => {
    history.replaceState(null, '', `#${t}`);
    setTab(t);
  };
  useEffect(() => {
    scrollTo(0, 0);
  }, [tab]);

  return (
    <SettingsContext.Provider value={settings}>
      <ExercisesContext.Provider value={exercises}>
        <div className={`bg-art bg-${bgValue(settings.background)}`} aria-hidden="true" />
        <main className="app">
          {!standalone && isIOS && (
            <div className="safari-note small">
              You are in Safari. Workouts saved here are kept apart from the Repwell home screen app. To use the app, open it from your home screen, or tap Share, then Add to Home Screen.
            </div>
          )}
          {tab === 'workout' && <WorkoutScreen />}
          {tab === 'progress' && <ProgressScreen />}
          {tab === 'library' && <LibraryScreen view={libView} onView={chooseLibView} />}
          {tab === 'settings' && <SettingsScreen />}
        </main>
        <RestTimerBar />
        <UndoBar />
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => go(t.id)}>
              <i className="tab-ico">
                <Icon name={t.icon} size={22} />
                {t.id === 'workout' && running && tab !== 'workout' && <b className="tab-live" aria-label="Workout running" />}
              </i>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
      </ExercisesContext.Provider>
    </SettingsContext.Provider>
  );
}
