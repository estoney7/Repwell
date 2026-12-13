import { useState } from 'react';
import { saveSettings } from '../lib/db';
import { workoutSetCount, workoutVolumeKg } from '../lib/calc';
import type { Workout } from '../lib/types';
import { Sheet, useSettings } from './common';

export const DEFAULT_SHORTCUT = 'Repwell to Health';

const local = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** Text handed to the Shortcut: a small JSON dictionary the Shortcut reads with "Get Dictionary from Input". */
export function healthPayload(w: Workout): string {
  const minutes = Math.max(1, Math.round((new Date(w.endedAt ?? w.startedAt).getTime() - new Date(w.startedAt).getTime()) / 60000));
  return JSON.stringify({ name: w.name, start: local(w.startedAt), end: local(w.endedAt ?? w.startedAt), minutes, sets: workoutSetCount(w), volumeKg: Math.round(workoutVolumeKg(w)) });
}

/** Minutes only: the simplest input for a Shortcut, which works out the start time itself. */
export function healthMinutes(w: Workout): number {
  return Math.max(1, Math.round((new Date(w.endedAt ?? w.startedAt).getTime() - new Date(w.startedAt).getTime()) / 60000));
}

export function shortcutUrl(name: string, w: Workout): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${healthMinutes(w)}`;
}

function testUrl(name: string) {
  const now = new Date();
  const w = { name: 'Repwell test', startedAt: new Date(now.getTime() - 45 * 60000).toISOString(), endedAt: now.toISOString(), entries: [] } as unknown as Workout;
  return shortcutUrl(name, w);
}

export function SendToHealthButton({ w }: { w: Workout }) {
  const { healthShortcut } = useSettings();
  if (!healthShortcut) return null;
  return (
    <a className="btn primary block" href={shortcutUrl(healthShortcut, w)}>
      Send to Apple Health
    </a>
  );
}

export function HealthSection() {
  const s = useSettings();
  const [help, setHelp] = useState(false);
  return (
    <>
      <h3>Apple Health</h3>
      <div className="card">
        <label className="inline">
          Show "Send to Apple Health" after workouts
          <input type="checkbox" checked={!!s.healthShortcut} onChange={(e) => saveSettings({ healthShortcut: e.target.checked ? DEFAULT_SHORTCUT : null })} />
        </label>
        {s.healthShortcut && (
          <>
            <label>
              Shortcut name, exactly as in the Shortcuts app (capitals count)
              <input value={s.healthShortcut} autoCapitalize="none" autoCorrect="off" onChange={(e) => saveSettings({ healthShortcut: e.target.value })} />
            </label>
            <label className="inline">
              Open it automatically when I finish a workout
              <input type="checkbox" checked={!!s.healthAuto} onChange={(e) => saveSettings({ healthAuto: e.target.checked })} />
            </label>
            <a className="btn block" href={testUrl(s.healthShortcut)}>Test: send a sample 45 minute workout</a>
            <p className="muted small">The test logs a real 45 minute workout in Health starting now. Delete it in the Health app afterwards.</p>
          </>
        )}
        <button className="btn block" onClick={() => setHelp(true)}>How to set up the Shortcut</button>
        <p className="muted small">Web apps cannot write to Apple Health directly, so Repwell hands each finished workout to a Shortcut on your iPhone, which logs it as a strength training workout.</p>
      </div>
      {help && (
        <Sheet title="Apple Health Shortcut" onClose={() => setHelp(false)}>
          <p>One time setup in the Shortcuts app, about 3 minutes. Repwell sends the shortcut one thing: how many minutes the workout took, as a plain number like 45. The shortcut logs a workout that long, ending now.</p>
          <p>Each step adds one action: tap the "Search Actions" bar at the bottom, type the words in quotes, and tap the action that comes up.</p>
          <ol className="instructions steps-big">
            <li>Open Shortcuts and tap + (top right). Tap the name at the top, choose Rename, and type exactly: {s.healthShortcut || DEFAULT_SHORTCUT}. If you already made one, open it and delete every action except the "Receive" block (tap the x on each).</li>
            <li>Leave the "Receive ... from Nowhere" block at the top as it is.</li>
            <li>Search "Get Numbers from Input" and tap it. It should read "Get numbers from Shortcut Input". If not, tap the blue word and choose Shortcut Input.</li>
            <li>Search "Adjust Date" and tap it. It reads "Add 0 seconds to Date". Tap Add and change it to Subtract. Tap 0 seconds: choose minutes as the unit, then in the number box tap Select Variable and tap the Numbers bubble from step 3. Tap Date and choose Current Date. It should read "Subtract Numbers minutes from Current Date".</li>
            <li>Search "Log Workout" and tap it (Health). Tap the workout type and choose Traditional Strength Training. Tap the blue arrow (&gt;) to show all options.</li>
            <li>Set Duration: tap it, choose Select Variable, tap Numbers, and make sure the unit is min.</li>
            <li>Set Start Date: tap it, choose Select Variable, and tap Adjusted Date. Leave calories and distance empty.</li>
            <li>Tap Done. Do not test it with the play button in Shortcuts: there is no workout then, so it fails. Test from Repwell instead with the Test button above.</li>
          </ol>
          <p className="muted small">The first run asks to allow Shortcuts to write workouts to Health; allow it. If you said no before: Health app, your picture, Apps, Shortcuts, turn on Workouts.</p>
        </Sheet>
      )}
    </>
  );
}
