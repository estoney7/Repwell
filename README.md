# Repwell

A strength workout tracker built for iPhone Safari, used mid workout at the gym.
Rebuilt from scratch in December 2026 (version 2). It is not based on the original
ChatGPT built Repwell code, which could not be recovered.

## How it works

- Web app that installs to the home screen (Share, Add to Home Screen) and works with no signal.
- A new version downloads in the background and is used the next time the app opens, or from
  the button at the top of the screen or in Settings, About (3.3.3, 3.6.1, `src/lib/update.ts`).
- All data is stored on the device in IndexedDB. The only thing that leaves it is the automatic
  backup, and only if you connect it to a private GitHub repository of your own in Settings.
- Backups are versioned JSON files (`format: "repwell-backup"`, `version: 1`) saved with the
  iPhone share sheet. Restore can merge (match by id, newer wins) or replace. An automatic
  restore point is kept on the device after every workout and before every import (the newest
  10, then one a week for about 4 months). A merge onto a phone with no workouts also brings
  the settings back. The GitHub backup is never replaced by a much smaller one without asking.
- Every record has a permanent UUID. Library exercises use `lib:<Free Exercise DB id>`.
- Weights are stored in kilograms; the lb or kg setting only changes the display.

- Look (3.1): `src/design.css` sits on top of `src/styles.css` and sets type, colour, depth and motion.
  Titles and numbers use Barlow Condensed (SIL Open Font License, `src/fonts/OFL.txt`), kept in the
  app so it works offline. Surfaces are tinted by the accent chosen in Settings.
  Text comes in 6 sizes (11 to 26 px, listed at the top of the file); solid accent is kept for the one
  button to press next.

## Calculation rules

- Estimated 1RM: Epley, weight x (1 + reps / 30); a single returns the weight.
- Working sets: ticked off, not warmups, reps (or seconds) above 0. Only working sets count
  toward records and volume.
- Lift trends (2.48, `src/lib/liftTrend.ts`): best of the last 3 sessions against the 3 before, by
  estimated 1RM, reps or time. Climbing is 1% or more up, slipping 3% or more down. Workouts started
  lighter on purpose are left out. Only reads history; 1RM, records and volume are unchanged.
- Body map (2.48, `src/ui/bodyMap.tsx`): shaded against the most trained muscle shown, using the same
  set counts as Sets per muscle.
- Timed sets (2.47): an exercise is counted in reps or in seconds. The choice comes from the
  template, else how it was logged last time, else a time in the target (`3 x 45 s`) or the kind
  of exercise (planks, holds, carries, cardio). Seconds never count as reps, volume or 1RM.
- PRs (compared with earlier workouts only, never the first session of an exercise):
  heaviest weight, best estimated 1RM, best single set volume (weight x reps), and most
  reps at a given weight. For sets with no added weight: most reps, and the first set with
  weight added counts as a weight record. For timed sets: longest at that weight or heavier,
  and heaviest weight held.
- Muscle volume: each working set counts 1 set for every primary muscle of the exercise and
  0.5 set for every secondary muscle, per Monday to Sunday week. Compared with the average of
  the previous 4 weeks.
- Supersets: exercises sharing a `supersetId` run back to back; the rest timer starts only
  after the last exercise in the group that still has sets to do.
- Moving on (3.4, 3.6): when a tick makes it another exercise's turn, the page scrolls there and the panel
  for that set opens. Supersets go round, from the last exercise back to the first. Warm ups and drop
  sets are finished first and do not count as rounds.
- Prefill (3.6): sets hold the numbers from the last time on the same day, else from any other workout.
  Borrowed numbers give way to the ones done that day. The set to do next is never left blank when
  there is something to go by (3.6.1).
- Deload weeks start 10% lighter, and so does every program day the first time it is done after
  10 or more days off (within 4 weeks of coming back). Choosing full weights on the first day
  back turns it off for the other days. Eased sessions are skipped when filling in last time's
  weights, so the full weights come back the time after.
- A workout finished 45 min or more after its last ticked set ends at that set unless you say
  otherwise. Times can be changed on the Finish sheet and in a past workout.
- Workout length: averages use sessions of 8 min to 4 h with a known length. Imports that give
  dates but no times (Caliber) have no known length.

## Importing from other apps

Settings, Import from another app: CSV, TSV, flat JSON, or a ZIP holding one. Columns are
guessed from common names (Strong and Hevy style) and confirmed by the user, exercise names
are matched to the library (or created as custom), ids are derived from the file name and
workout so a second import of the same file is caught as a duplicate, and a restore point
is saved first. A set with a time and no reps comes in as a timed set; importing the same file
again offers to fill in times that versions before 2.47 left out. Caliber's strength export is checked against a real file; Strong and Hevy
headers have not been yet.

## Exercise library

880 exercises from the Free Exercise DB by yuhonas
(https://github.com/yuhonas/free-exercise-db), released into the public domain under the
Unlicense. Photos load from that repository. Those of the exercises in your templates are saved
on the device a few seconds after the app opens (about 55 KB each); others are kept once viewed.

## Apple Health

A web app cannot write to Apple Health, so a finished workout is handed to a Shortcut as text:
its length in minutes (`45`), or, for a workout that ended a while ago and once the Shortcut has
the date steps, its length and how many minutes ago it started (`45 2885`). The Shortcut splits
the text at the space, takes the last part for the start and the first for the length. The steps
are in the app under Settings, Apple Health.

## Developing

    npm install
    npm run dev      # local server
    npm test         # unit tests (Vitest)
    npm run build    # production build in dist/

Pushing to `main` runs the tests and deploys to GitHub Pages
(Settings, Pages, Source: GitHub Actions).

Database schema changes must add a new `version()` block in `src/lib/db.ts`; never edit an
existing one. Backup format changes must bump `BACKUP_VERSION` and keep reading older files.

## Layout

    src/lib/      data model, database, calculations, backup, timer (no UI)
    src/ui/       screens and components
    src/data/     exercise library
    tests/        unit tests

## Strength score (v2.4)

Method lives in `src/lib/strength.ts` and is shown in the app under Strength, How this is worked out.
Best Epley estimated 1RM per lift type (squat, hinge, bench, overhead press, row, pull-up) from working sets of 10 reps or fewer in the last 90 days, converted to the main lift, divided by bodyweight, scaled by (bodyweight / 83 kg men or 63 kg women)^(1/3), then divided by the median of drug tested unequipped powerlifters of the same sex and age. 100 = that median. Tiers: Beginner 0, Novice 35, Intermediate 55, Advanced 75, Elite 95. Balance = 100 x (1 - mean absolute deviation / mean).
Squat, bench and deadlift medians: van den Hoek DJ et al. (2024), J Sci Med Sport 27(10):734-742, CC BY 4.0, Tables 3 and 4. Overhead press, row and pull-up standards (0.65, 0.80, 1.25 x bench median) are Repwell estimates.
