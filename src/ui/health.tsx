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
export function healthPayload(w: Workout, factor?: (exerciseId: string) => number): string {
  const minutes = Math.max(1, Math.round((new Date(w.endedAt ?? w.startedAt).getTime() - new Date(w.startedAt).getTime()) / 60000));
  return JSON.stringify({ name: w.name, start: local(w.startedAt), end: local(w.endedAt ?? w.startedAt), minutes, sets: workoutSetCount(w), volumeKg: Math.round(workoutVolumeKg(w, factor)) });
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
  // The shortcut is only given the minutes and logs a workout ending now, so an older one lands on today.
  const old = !!w.endedAt && Date.now() - new Date(w.endedAt).getTime() > 60 * 60000;
  return (
    <>
      <a className="btn primary block" href={shortcutUrl(healthShortcut, w)}>
        Send to Apple Health
      </a>
      {old && <p className="muted small">This finished a while ago, and the shortcut logs it as ending now. To keep the real date, add it by hand in the Health app instead.</p>}
    </>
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
          <p>Each step adds one action: tap the "Search Actions" bar at the bottom, type the words in quotes, and tap the action that comes up. A word in blue is a setting you can tap.</p>
          <ol className="instructions steps-big">
            <li>Open Shortcuts, go to the Shortcuts tab and tap + (top right). Tap the name at the top (New Shortcut), choose Rename, and type exactly: {s.healthShortcut || DEFAULT_SHORTCUT}. If you already made one with this name, delete it first (press and hold it, Delete) so you start clean.</li>
            <li>Search "Get Numbers from Input" and tap it. It reads "Get numbers from Input". Tap the blue word Input and choose Shortcut Input. A grey block that starts with "Receive" appears at the top; leave it as it is.</li>
            <li>Search "Adjust Date" and tap it. It reads "Add 0 seconds to Date". Tap the blue word Add and choose Subtract. Tap 0 seconds, change the unit to minutes, then tap the number and pick the Numbers bubble from the bar above the keyboard. Tap the blue word Date and choose Current Date. It should now read "Subtract Numbers minutes from Current Date".</li>
            <li>Search "Log Workout" and tap the one with the Health icon. It reads "Log Workout workout" with the type in blue. Tap the type and choose Traditional Strength Training.</li>
            <li>Tap the small arrow at the right end of that action to show its options: Date, Duration, Calories and Distance.</li>
            <li>Date: tap it and pick the Adjusted Date bubble from the bar above the keyboard (or tap Select Variable, then Adjusted Date). This is when the workout started.</li>
            <li>Duration: tap the number, pick the Numbers bubble, and set the unit to minutes. Then set Calories to 0 and Distance to 0. Do not leave them empty: Shortcuts fails with "There was a problem running the shortcut" if either is blank.</li>
            <li>Optional: in the Receive block, tap Continue (under "If there's no input") and choose Ask For, then Text. Then the play button in Shortcuts asks for the minutes, which is handy for logging by hand. Tap Done and test from Repwell with the Test button above.</li>
          </ol>
          <p>When it is right, the shortcut has 4 blocks: Receive, Get numbers from Shortcut Input, Subtract Numbers minutes from Current Date, and Log Traditional Strength Training workout.</p>
          <p className="muted small">The first run asks to allow Shortcuts to write workouts to Health; allow it. If you said no before: Health app, your picture, Apps, Shortcuts, turn on Workouts.</p>
        </Sheet>
      )}
    </>
  );
}
