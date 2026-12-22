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

/** Length in minutes, the first number the Shortcut gets. */
export function healthMinutes(w: Workout): number {
  return Math.max(1, Math.round((new Date(w.endedAt ?? w.startedAt).getTime() - new Date(w.startedAt).getTime()) / 60000));
}

/** Whether the workout finished just now, so "ending now" is right. */
const endsNow = (w: Workout, now: number) => now - new Date(w.endedAt ?? w.startedAt).getTime() < 5 * 60000;

/**
 * What the Shortcut is given. A workout that just finished: its minutes, such as "45", which
 * every version of the Shortcut understands. An older one (2.47): its minutes and how many
 * minutes ago it started, such as "45 2885". The Shortcut takes the last number for the
 * start and the first for the length, so with a single number both are the same.
 */
export function healthText(w: Workout, dated: boolean | undefined, now = Date.now()): string {
  const minutes = healthMinutes(w);
  if (!dated || endsNow(w, now)) return String(minutes);
  return `${minutes} ${Math.max(minutes, Math.round((now - new Date(w.startedAt).getTime()) / 60000))}`;
}

export function shortcutUrl(name: string, w: Workout, dated?: boolean, now = Date.now()): string {
  return `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(healthText(w, dated, now))}`;
}

/** Whether Finish may open the Shortcut by itself: not when it would log the wrong time. */
export const canHandOver = (w: Workout, dated: boolean | undefined, now = Date.now()) => !!dated || endsNow(w, now);

function testUrl(name: string, dated?: boolean) {
  // With the date steps in place the sample is from 24 h ago, so the test proves the date works.
  const end = Date.now() - (dated ? 24 * 60 * 60000 : 0);
  const w = { name: 'Repwell test', startedAt: new Date(end - 45 * 60000).toISOString(), endedAt: new Date(end).toISOString(), entries: [] } as unknown as Workout;
  return shortcutUrl(name, w, dated);
}

export function SendToHealthButton({ w }: { w: Workout }) {
  const { healthShortcut, healthDated } = useSettings();
  if (!healthShortcut) return null;
  const old = !endsNow(w, Date.now());
  return (
    <>
      {/* How long ago it started is worked out again at the tap, in case this has been open a while. */}
      <a className="btn primary block" href={shortcutUrl(healthShortcut, w, healthDated)} onClick={(e) => void (e.currentTarget.href = shortcutUrl(healthShortcut, w, healthDated))}>
        Send to Apple Health
      </a>
      {old && !healthDated && <p className="muted small">This did not finish just now, and your shortcut logs it as ending now. To log older workouts with their real date, add 2 steps to the shortcut: Settings, Apple Health, Add the real date.</p>}
      {old && healthDated && <p className="muted small">Logs it with its real date and start time.</p>}
    </>
  );
}

// Wording shared by the full setup and the short version for a shortcut that already works.
const LAST_ITEM = 'Tap First Item and choose Last Item. Make sure it reads "Get Last Item from Numbers"; if it names something else, tap that and pick Numbers.';
const START_RESULT = 'It should now read "Subtract Item from List minutes from Current Date".';
const FIRST_ITEM = 'Leave it on First Item, then tap the word after "from", choose Select Variable, and tap the Numbers bubble under "Get numbers from Shortcut Input". It should read "Get First Item from Numbers".';

export function HealthSection() {
  const s = useSettings();
  const [help, setHelp] = useState(false);
  const [dateHelp, setDateHelp] = useState(false);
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
            <label className="inline">
              My shortcut has the date steps
              <input type="checkbox" checked={!!s.healthDated} onChange={(e) => saveSettings({ healthDated: e.target.checked })} />
            </label>
            {!s.healthDated && <button className="btn block" onClick={() => setDateHelp(true)}>Add the real date (2 steps, 2 minutes)</button>}
            <a className="btn block" href={testUrl(s.healthShortcut, s.healthDated)} onClick={(e) => void (e.currentTarget.href = testUrl(s.healthShortcut!, s.healthDated))}>
              {s.healthDated ? 'Test: send a sample from yesterday' : 'Test: send a sample 45 minute workout'}
            </a>
            <p className="muted small">The test logs a real 45 minute workout in Health {s.healthDated ? 'at this time yesterday' : 'ending now'}. Delete it in the Health app afterwards.</p>
          </>
        )}
        <button className="btn block" onClick={() => setHelp(true)}>How to set up the Shortcut</button>
        <p className="muted small">Web apps cannot write to Apple Health directly, so Repwell hands each finished workout to a Shortcut on your iPhone, which logs it as a strength training workout.</p>
      </div>
      {dateHelp && (
        <Sheet title="Add the real date" onClose={() => setDateHelp(false)}>
          <p>This changes the shortcut you already have, so older workouts keep their real date and start time. Workouts you send right after finishing work the same as before.</p>
          <p>Open Shortcuts, then tap the three dots on {s.healthShortcut || DEFAULT_SHORTCUT} to edit it.</p>
          <ol className="instructions steps-big">
            <li>Search "Get Item from List" and tap it. It lands at the bottom and reads "Get First Item from" something. Press and hold it, and drag it to just under "Get numbers from Shortcut Input". {LAST_ITEM}</li>
            <li>In the block "Subtract Numbers minutes from Current Date", tap the blue word Numbers, choose Select Variable, and tap the bubble under the block you just moved. {START_RESULT}</li>
            <li>Search "Get Item from List" and add it again. Drag this one to just above the Log Workout block. {FIRST_ITEM}</li>
            <li>In the Log Workout block, tap the Duration number, choose Select Variable, and tap the bubble under the "Get First Item" block. The unit stays minutes, and Calories and Distance stay 0. Tap Done.</li>
          </ol>
          <p>The shortcut now has 6 blocks: Receive, Get numbers, Get Last Item, Subtract from Current Date, Get First Item, and Log Workout.</p>
          <button className="btn primary block" onClick={() => { void saveSettings({ healthDated: true }); setDateHelp(false); }}>Done, my shortcut has the date steps</button>
          <p className="muted small">Then tap the Test button. It logs a 45 minute workout at this time yesterday. If it lands on yesterday in the Health app, it works. If anything goes wrong, turn off "My shortcut has the date steps" and Repwell sends only the minutes again.</p>
        </Sheet>
      )}
      {help && (
        <Sheet title="Apple Health Shortcut" onClose={() => setHelp(false)}>
          <p>One time setup in the Shortcuts app, about 5 minutes. Repwell sends the shortcut plain numbers: how many minutes the workout took and, for an older workout, how many minutes ago it started. The shortcut logs it with the right date and length. If your shortcut already works, use Add the real date instead of starting over.</p>
          <p>Each step adds one action: tap the "Search Actions" bar at the bottom, type the words in quotes, and tap the action that comes up. A word in blue is a setting you can tap.</p>
          <ol className="instructions steps-big">
            <li>Open Shortcuts, go to the Shortcuts tab and tap + (top right). Tap the name at the top (New Shortcut), choose Rename, and type exactly: {s.healthShortcut || DEFAULT_SHORTCUT}. If you already made one with this name, delete it first (press and hold it, Delete) so you start clean.</li>
            <li>Search "Get Numbers from Input" and tap it. It reads "Get numbers from Input". Tap the blue word Input and choose Shortcut Input. A grey block that starts with "Receive" appears at the top; leave it as it is.</li>
            <li>Search "Get Item from List" and tap it. {LAST_ITEM}</li>
            <li>Search "Adjust Date" and tap it. It reads "Add 0 seconds to Date". Tap the blue word Add and choose Subtract. Tap 0 seconds, change the unit to minutes, then tap the number and pick the Item from List bubble from the bar above the keyboard. Tap the blue word Date and choose Current Date. {START_RESULT}</li>
            <li>Search "Get Item from List" and add it again. {FIRST_ITEM}</li>
            <li>Search "Log Workout" and tap the one with the Health icon. It reads "Log Workout workout" with the type in blue. Tap the type and choose Traditional Strength Training.</li>
            <li>Tap the small arrow at the right end of that action to show its options: Date, Duration, Calories and Distance.</li>
            <li>Date: tap it and pick the Adjusted Date bubble from the bar above the keyboard (or tap Select Variable, then Adjusted Date). This is when the workout started.</li>
            <li>Duration: tap the number, choose Select Variable, tap the bubble under the "Get First Item" block, and set the unit to minutes. Then set Calories to 0 and Distance to 0. Do not leave them empty: Shortcuts fails with "There was a problem running the shortcut" if either is blank.</li>
            <li>Optional: in the Receive block, tap Continue (under "If there's no input") and choose Ask For, then Text. Then the play button in Shortcuts asks for the minutes, which is handy for logging by hand. Tap Done and test from Repwell with the Test button above.</li>
          </ol>
          <p>When it is right, the shortcut has 6 blocks: Receive, Get numbers from Shortcut Input, Get Last Item from Numbers, Subtract Item from List minutes from Current Date, Get First Item from Numbers, and Log Traditional Strength Training workout.</p>
          <button className="btn primary block" onClick={() => { void saveSettings({ healthDated: true, healthShortcut: s.healthShortcut || DEFAULT_SHORTCUT }); setHelp(false); }}>Done, my shortcut is set up</button>
          <p className="muted small">The first run asks to allow Shortcuts to write workouts to Health; allow it. If you said no before: Health app, your picture, Apps, Shortcuts, turn on Workouts.</p>
        </Sheet>
      )}
    </>
  );
}
