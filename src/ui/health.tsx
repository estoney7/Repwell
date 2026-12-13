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

export function SendToHealthButton({ w }: { w: Workout }) {
  const { healthShortcut } = useSettings();
  if (!healthShortcut) return null;
  return (
    <a className="btn block" href={shortcutUrl(healthShortcut, w)}>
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
          <label>
            Shortcut name
            <input value={s.healthShortcut} onChange={(e) => saveSettings({ healthShortcut: e.target.value })} />
          </label>
        )}
        <button className="btn block" onClick={() => setHelp(true)}>How to set up the Shortcut</button>
        <p className="muted small">Web apps cannot write to Apple Health directly, so Repwell hands each finished workout to a Shortcut on your iPhone, which logs it as a strength training workout.</p>
      </div>
      {help && (
        <Sheet title="Apple Health Shortcut" onClose={() => setHelp(false)}>
          <p>Quickest: try the ready-made Shortcut. Tap below, then open the downloaded file and choose Shortcuts. If iPhone says unsigned shortcuts can't be imported, use the steps underneath instead.</p>
          <a className="btn primary block" href="Repwell-to-Health.shortcut" download="Repwell to Health.shortcut">Download the ready-made Shortcut</a>
          <p>Or build it in the Shortcuts app, about 3 minutes:</p>
          <ol className="instructions">
            <li>Open Shortcuts, tap + to make a new shortcut, and name it exactly "{s.healthShortcut || DEFAULT_SHORTCUT}".</li>
            <li>If the shortcut asks what input it receives, choose Text.</li>
            <li>Add the action "Get Dictionary from Input". Its input is Shortcut Input.</li>
            <li>Add "Get Dictionary Value": get Value for key "start" in Dictionary. Then add "Get Dates from Input" on that value.</li>
            <li>Add another "Get Dictionary Value" for key "minutes".</li>
            <li>Add the Health action "Log Workout". Set Type to Traditional Strength Training, Start Date to the date from step 4, and Duration to the minutes value from step 5 (in minutes). Leave calories blank or fill them in yourself.</li>
            <li>Save. The first time Repwell runs it, iPhone asks to allow Shortcuts to open and to write to Health. Allow both.</li>
          </ol>
          <p className="muted small">Repwell sends: name, start, end, minutes, sets and volumeKg. If Shortcuts says it cannot find the shortcut, check the name matches exactly.</p>
        </Sheet>
      )}
    </>
  );
}
