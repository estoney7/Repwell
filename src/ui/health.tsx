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
 * minutes ago it started, such as "45 2885". The Shortcut splits it at the space (Get
 * Numbers from Input keeps only the first number), then takes the last part for the start
 * and the first for the length, so with a single number both are the same.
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
      {old && !healthDated && <p className="muted small">This did not finish just now, and your shortcut logs it as ending now. To log older workouts with their real date, change the shortcut once: Settings, Apple Health, Add the real date.</p>}
      {old && healthDated && <p className="muted small">Logs it with its real date and start time.</p>}
    </>
  );
}

// Wording shared by the full setup and the short version for a shortcut that already works.
// The block names match the finished shortcut on a real iPhone, December 2026.
const SPLIT = 'Tap what comes after "Split" (tap Clear if a bubble is already there) and pick Shortcut Input from the bar above the keyboard. Then tap New Lines and choose Spaces. It should read "Split Shortcut Input by Spaces".';
const LAST_ITEM = 'Tap First Item and choose Last Item. It should read "Get Last Item from Split Text". If it names something else after "from", change that to Split Text.';
const START_RESULT = 'It should now read "Subtract Item from List minutes from Current Date".';
const FIRST_ITEM = 'Leave it on First Item, and change what comes after "from" to Split Text. It should read "Get First Item from Split Text".';
const DURATION = 'tap Select Variable on the bar above the keyboard, and tap the Item from List bubble under the "Get First Item" block. The unit is minutes.';

/** What trips people up in the Shortcuts app, read before the steps. */
function ShortcutTips({ drag }: { drag?: boolean }) {
  return (
    <>
      <h4>Good to know first</h4>
      <ul className="instructions steps-big">
        {drag && <li>A new block lands at the bottom. Press and hold it, and drag it into place before you go on. A block can only use bubbles from the blocks above it.</li>}
        <li>To change a blue bubble, tap it and tap Clear. Then tap the empty field and pick the new one from the bar above the keyboard. Swipe the bar sideways to see them all.</li>
        <li>Two bubbles end up with the same name, Item from List. Select Variable, on that same bar, shows each bubble under its own block, so you can tell which is which.</li>
      </ul>
    </>
  );
}

/** The finished shortcut, block by block, to compare with the phone. */
function FinishedBlocks() {
  return (
    <>
      <h4>What it should look like, top to bottom</h4>
      <ol className="instructions steps-big">
        <li>Receive (any input)</li>
        <li>Split Shortcut Input by Spaces</li>
        <li>Get Last Item from Split Text</li>
        <li>Subtract Item from List minutes from Current Date</li>
        <li>Get First Item from Split Text</li>
        <li>Log Traditional Strength Training workout, with Date set to Adjusted Date, Duration to Item from List in minutes, and Calories and Distance to 0</li>
      </ol>
      <p className="muted small">A "Stop and output Workout" block at the very end is fine too.</p>
    </>
  );
}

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
            {!s.healthDated && <button className="btn block" onClick={() => setDateHelp(true)}>Add the real date (6 steps)</button>}
            <a className="btn block" href={testUrl(s.healthShortcut, s.healthDated)} onClick={(e) => void (e.currentTarget.href = testUrl(s.healthShortcut!, s.healthDated))}>
              {s.healthDated ? 'Test: send a sample from yesterday' : 'Test: send a sample 45 minute workout'}
            </a>
            <p className="muted small">The test logs a real 45 minute workout in Health {s.healthDated ? 'at this time yesterday' : 'ending now'}. Delete it in the Health app afterwards.{s.healthDated && ' If it comes out about 25 hours long, Duration in the shortcut has the wrong Item from List bubble: it needs the one under "Get First Item".'}</p>
          </>
        )}
        <button className="btn block" onClick={() => setHelp(true)}>How to set up the Shortcut</button>
        <p className="muted small">Web apps cannot write to Apple Health directly, so Repwell hands each finished workout to a Shortcut on your iPhone, which logs it as a strength training workout.</p>
      </div>
      {dateHelp && (
        <Sheet title="Add the real date" onClose={() => setDateHelp(false)}>
          <p>This changes the shortcut you already have, so older workouts keep their real date and start time. Workouts you send right after finishing work the same as before.</p>
          <p>If your shortcut already has a "Split Shortcut Input by Spaces" block, it is done. Go straight to the button at the bottom.</p>
          <p>Open Shortcuts, then tap the three dots on {s.healthShortcut || DEFAULT_SHORTCUT} to edit it. To add a block, type its name in "Search Actions" at the bottom and tap it.</p>
          <ShortcutTips drag />
          <h4>Steps</h4>
          <ol className="instructions steps-big">
            <li>Add "Split Text" and drag it to just under the Receive block. {SPLIT}</li>
            <li>Add "Get Item from List" and drag it to just under the Split block. {LAST_ITEM}</li>
            <li>In the block "Subtract Numbers minutes from Current Date", tap Numbers and tap Clear. Tap the empty field and pick Item from List. {START_RESULT}</li>
            <li>Add "Get Item from List" again, and drag this one to just above the Log Workout block. {FIRST_ITEM}</li>
            <li>In the Log Workout block, tap the small blue arrow to show its options. Tap the Duration bubble and tap Clear. Tap the empty field, {DURATION} Leave Date on Adjusted Date, and Calories and Distance on 0.</li>
            <li>Delete the old "Get numbers from Shortcut Input" block with the x in its corner. It only keeps the first number, so the date would be lost. Then tap the back arrow at the top left, which saves it.</li>
          </ol>
          <FinishedBlocks />
          <button className="btn primary block" onClick={() => { void saveSettings({ healthDated: true }); setDateHelp(false); }}>Done, my shortcut has the date steps</button>
          <p className="muted small">Then tap the Test button. It logs a 45 minute workout at this time yesterday. If Health shows yesterday and 45 minutes, it works. If it is about 25 hours long, Duration has the wrong Item from List bubble. If anything goes wrong, turn off "My shortcut has the date steps" and Repwell sends only the minutes again.</p>
        </Sheet>
      )}
      {help && (
        <Sheet title="Apple Health Shortcut" onClose={() => setHelp(false)}>
          <p>One time setup in the Shortcuts app, about 5 minutes. Repwell sends the shortcut plain numbers with a space between them: how many minutes the workout took and, for an older workout, how many minutes ago it started. The shortcut splits them and logs the workout with the right date and length.{s.healthShortcut && !s.healthDated && ' If your shortcut already works, use Add the real date instead of starting over.'}</p>
          <p>Each step adds one action: tap the "Search Actions" bar at the bottom, type the words in quotes, and tap the action that comes up. A word in blue is a setting you can tap.</p>
          <ShortcutTips />
          <h4>Steps</h4>
          <ol className="instructions steps-big">
            <li>Open Shortcuts, go to the Shortcuts tab and tap + (top right). Tap the name at the top (New Shortcut), choose Rename, and type exactly: {s.healthShortcut || DEFAULT_SHORTCUT}. If you already made one with this name, delete it first (press and hold it, Delete) so you start clean.</li>
            <li>Search "Split Text" and tap it. It reads "Split Text by New Lines". {SPLIT} A grey block that starts with "Receive" appears at the top; leave it as it is.</li>
            <li>Search "Get Item from List" and tap it. {LAST_ITEM}</li>
            <li>Search "Adjust Date" and tap it. It reads "Add 0 seconds to Date". Tap the blue word Add and choose Subtract. Tap 0 seconds, change the unit to minutes, then tap the number and pick the Item from List bubble from the bar above the keyboard. Tap the blue word Date and choose Current Date. {START_RESULT}</li>
            <li>Search "Get Item from List" and add it again. {FIRST_ITEM}</li>
            <li>Search "Log Workout" and tap the one with the Health icon. It reads "Log Workout workout" with the type in blue. Tap the type and choose Traditional Strength Training.</li>
            <li>Tap the small arrow at the right end of that action to show its options: Date, Duration, Calories and Distance.</li>
            <li>Date: tap it and pick the Adjusted Date bubble from the bar above the keyboard (or tap Select Variable, then Adjusted Date). This is when the workout started.</li>
            <li>Duration: tap the number, {DURATION} The other Item from List bubble is how long ago the workout started, so picking that one makes the workout far too long. Then set Calories to 0 and Distance to 0. Do not leave them empty: Shortcuts fails with "There was a problem running the shortcut" if either is blank.</li>
            <li>Optional: in the Receive block, tap Continue (under "If there's no input") and choose Ask For, then Text. Then the play button in Shortcuts asks for the numbers, which is handy for logging by hand: 45 is a 45 minute workout that ends now, and 45 1000 is one that started 1000 minutes ago.</li>
          </ol>
          <FinishedBlocks />
          <button className="btn primary block" onClick={() => { void saveSettings({ healthDated: true, healthShortcut: s.healthShortcut || DEFAULT_SHORTCUT }); setHelp(false); }}>Done, my shortcut is set up</button>
          <p className="muted small">Then tap the Test button. The first run asks to allow Shortcuts to write workouts to Health; allow it. If you said no before: Health app, your picture, Apps, Shortcuts, turn on Workouts.</p>
        </Sheet>
      )}
    </>
  );
}
