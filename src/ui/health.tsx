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

export function shortcutUrl(name: string, w: Workout): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(healthPayload(w))}`;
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
          <p>One time setup in the Shortcuts app, about 5 minutes. Each step adds one action: tap the "Search Actions" bar at the bottom, type the words in quotes, and tap the action that comes up. New actions go at the bottom of the list.</p>
          <ol className="instructions steps-big">
            <li>Open Shortcuts and tap + (top right). Tap the name at the top, choose Rename, and type exactly: {s.healthShortcut || DEFAULT_SHORTCUT}</li>
            <li>A "Receive ... from Nowhere" block may appear at the top. Leave it as it is.</li>
            <li>Search "Get Dictionary from Input" and tap it. It should read "Get dictionary from Shortcut Input". If it does not say Shortcut Input, tap that blue word and choose Shortcut Input.</li>
            <li>Search "Get Dictionary Value" and tap it. It reads "Get Value for Key in Dictionary". Tap the faded word Key and type: start</li>
            <li>Search "Set Variable" and tap it. Tap Variable Name and type: Start. It should read "Set variable Start to Dictionary Value".</li>
            <li>Search "Get Dictionary Value" again and tap it. Tap Key and type: minutes. Then tap the blue word after "in" (it will say Dictionary Value or Variable), choose Select Variable, and tap the orange "Dictionary" bubble on the step 3 action. It should read "Get Value for minutes in Dictionary".</li>
            <li>Search "Set Variable" again and tap it. Name it: Minutes</li>
            <li>Search "Log Workout" and tap it (it is a Health action). Tap the workout type and choose Traditional Strength Training.</li>
            <li>In the same action, tap Duration. Clear the number, tap the variable button above the keyboard (or Select Variable), and choose Minutes. Make sure the unit says min.</li>
            <li>Tap the small arrow on the Log Workout action to show more options. Tap the start date, choose Select Variable, and tap Start. Leave calories and distance empty.</li>
            <li>Tap Done (or the back arrow). In Repwell, turn on Show "Send to Apple Health" above. After your next workout, tap Send to Apple Health. The first time, allow Shortcuts to open and to write to Health.</li>
          </ol>
          <p className="muted small">The shortcut name must match exactly, capitals included. If Health says the start date is missing, open the shortcut and check step 10. Repwell sends: name, start, end, minutes, sets and volumeKg.</p>
        </Sheet>
      )}
    </>
  );
}
