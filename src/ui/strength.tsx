import { useMemo, useState } from 'react';
import { saveSettings } from '../lib/db';
import { formatWeight, fromDisplay, toDisplay } from '../lib/calc';
import {
  balanceLabel,
  MAX_REPS,
  PATTERN_LABEL,
  PATTERN_MAIN,
  profileReady,
  strengthScore,
  TIERS,
  WINDOW_DAYS,
  type StrengthResult
} from '../lib/strength';
import type { Profile, Workout } from '../lib/types';
import { exerciseName, fmtDate, Icon, NumberBox, Sheet, useExercises, useSettings } from './common';

const EMPTY: Profile = { sex: null, birthYear: null, bodyweightKg: null };
const TIER_CLASS: Record<string, string> = { Beginner: 't0', Novice: 't1', Intermediate: 't2', Advanced: 't3', Elite: 't4' };

function useStrength(finished: Workout[]) {
  const { profile } = useSettings();
  const { byId } = useExercises();
  return useMemo(() => {
    if (!profileReady(profile)) return null;
    const name = (id: string) => byId.get(id)?.name;
    const now = strengthScore(finished, name, profile);
    const before = strengthScore(finished, name, profile, new Date(Date.now() - 30 * 86400000));
    return { now, before };
  }, [finished, profile, byId]);
}

/** Workouts per week and working sets per week, averaged over the last 4 weeks. */
function consistency(finished: Workout[]) {
  const since = new Date(Date.now() - 28 * 86400000).toISOString();
  const recent = finished.filter((w) => w.startedAt >= since);
  const sets = recent.reduce((n, w) => n + w.entries.reduce((m, e) => m + e.sets.filter((s) => s.done && s.type !== 'warmup').length, 0), 0);
  return { perWeek: recent.length / 4, setsPerWeek: Math.round(sets / 4) };
}

/** Score bar from 0 to 125 with tier bands and a marker. */
function TierBar({ score }: { score: number }) {
  const max = 125;
  return (
    <div className="tierbar" aria-hidden="true">
      {TIERS.map((t, i) => {
        const end = TIERS[i + 1]?.min ?? max;
        return <span key={t.name} className={TIER_CLASS[t.name]} style={{ width: `${((end - t.min) / max) * 100}%` }} />;
      })}
      <i style={{ left: `${(Math.min(score, max) / max) * 100}%` }} />
    </div>
  );
}

export function StrengthCard({ finished }: { finished: Workout[] }) {
  const s = useStrength(finished);
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState(false);
  const sheet = profile && (
    <Sheet title="Strength profile" onClose={() => setProfile(false)}>
      <ProfileForm onDone={() => setProfile(false)} />
    </Sheet>
  );
  if (!s) {
    return (
      <div className="panel strength-empty">
        <div className="panel-head">
          <h3>Strength score</h3>
        </div>
        <p className="small muted">See how strong you are for your size and age, and which lifts lag behind. It needs your bodyweight, age and which standards to compare with.</p>
        <button className="btn block" onClick={() => setProfile(true)}>Set up strength score</button>
        {sheet}
      </div>
    );
  }
  const { now, before } = s;
  const delta = now?.score != null && before?.score != null ? now.score - before.score : null;
  return (
    <>
      <button className="strength-card" onClick={() => setOpen(true)}>
        <span className="sc-half">
          <span className="sc-label">Strength</span>
          {now?.score != null ? (
            <>
              <span className="sc-num">
                {now.score}
                {delta != null && delta !== 0 && <span className={`sc-delta ${delta > 0 ? 'up' : 'down'}`}>{delta > 0 ? `+${delta}` : delta}</span>}
              </span>
              <span className={`tier-pill ${TIER_CLASS[now.tier!]}`}>{now.tier}</span>
            </>
          ) : (
            <span className="sc-none">Log a squat, deadlift, bench, press, row or pull-up</span>
          )}
        </span>
        <span className="sc-half">
          <span className="sc-label">Balance</span>
          {now?.balance != null ? (
            <>
              <span className="sc-num">{now.balance}%</span>
              <span className="tier-pill plain">{balanceLabel(now.balance)}</span>
            </>
          ) : (
            <span className="sc-none">Needs 3 lift types</span>
          )}
        </span>
        <Icon name="chevron" size={18} />
      </button>
      {sheet}
      {open && <StrengthSheet r={now} finished={finished} onClose={() => setOpen(false)} />}
    </>
  );
}

function StrengthSheet({ r, finished, onClose }: { r: StrengthResult | null; finished: Workout[]; onClose: () => void }) {
  const { unit } = useSettings();
  const { byId } = useExercises();
  const [edit, setEdit] = useState(false);
  const c = consistency(finished);
  const mean = r?.score ?? 0;
  return (
    <Sheet title="Strength" onClose={onClose} actions={<button className="btn small" onClick={() => setEdit(!edit)}>{edit ? 'Done' : 'Profile'}</button>}>
      {edit && <ProfileForm onDone={() => setEdit(false)} />}
      {r?.score != null && (
        <div className="panel">
          <div className="sc-big">
            <div>
              <div className="sc-label">Strength score</div>
              <div className="sc-num big">{r.score}</div>
            </div>
            <span className={`tier-pill ${TIER_CLASS[r.tier!]}`}>{r.tier}</span>
          </div>
          <TierBar score={r.score} />
          <div className="tier-scale">
            {TIERS.map((t) => (
              <span key={t.name}>{t.min}</span>
            ))}
          </div>
          {r.balance != null && (
            <p className="small">
              Balance {r.balance}%, {balanceLabel(r.balance).toLowerCase()}.
              {r.lagging.length ? ` Lagging: ${r.lagging.map((p) => PATTERN_LABEL[p].toLowerCase()).join(', ')}.` : ' No lift type is far behind the others.'}
            </p>
          )}
        </div>
      )}
      <div className="panel">
        <div className="panel-head">
          <h3>By lift type</h3>
          <span className="muted small">best of last {WINDOW_DAYS} days</span>
        </div>
        <ul className="list compact">
          {r?.patterns.map((p) => (
            <li key={p.pattern} className="pat-row">
              <div className="pat-top">
                <span className="grow">
                  <span className="trow-name">{PATTERN_LABEL[p.pattern]}</span>
                  {r.lagging.includes(p.pattern) && <span className="lag">Lagging</span>}
                </span>
                <span className={`tier-pill small ${TIER_CLASS[p.tier]}`}>{p.tier}</span>
                <strong className="pat-score">{p.score}</strong>
              </div>
              <div className="pat-bar"><span className={TIER_CLASS[p.tier]} style={{ width: `${Math.min(100, (p.score / 125) * 100)}%` }} /><i style={{ left: `${(mean / 125) * 100}%` }} /></div>
              <div className="muted small clamp">
                {exerciseName(byId, p.exerciseId)}: {p.weightKg != null ? `${formatWeight(p.weightKg, unit)} ${unit}` : 'body weight'} x {p.reps}, {fmtDate(p.date, { month: 'short', day: 'numeric' })}
              </div>
              <div className="muted small">
                About {Math.round(toDisplay(p.e1rmKg, unit)!)} {unit} {PATTERN_MAIN[p.pattern].split(' (')[0]} for one rep
              </div>
            </li>
          ))}
          {r?.missing.map((p) => (
            <li key={p} className="pat-row missing">
              <div className="pat-top">
                <span className="grow trow-name">{PATTERN_LABEL[p]}</span>
                <span className="muted small">No recent sets</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className="panel">
        <div className="panel-head">
          <h3>Training, last 4 weeks</h3>
        </div>
        <div className="tiles inset">
          <div><strong>{c.perWeek.toFixed(1)}</strong><span>workouts a week</span></div>
          <div><strong>{c.setsPerWeek}</strong><span>sets a week</span></div>
        </div>
        <p className="muted small">Shown beside the score, not mixed into it, so a tier always means the same strength.</p>
      </div>
      <details className="method">
        <summary>How this is worked out</summary>
        <ol className="plain small">
          <li>Six lift types: squat, hinge (deadlift), horizontal push (bench), overhead push, row and pull-up. Each uses your best estimated one rep max from the last {WINDOW_DAYS} days, so it drops if you stop training.</li>
          <li>One rep max is estimated with the Epley formula, weight x (1 + reps / 30), from working sets of {MAX_REPS} reps or fewer. Warmups do not count.</li>
          <li>Variations are converted to the main lift: front squat / 0.85, Romanian or stiff leg deadlift / 0.75, incline bench / 0.83, close grip bench / 0.90, pause squat x 1.1, chin-up x 0.95. Pull-ups and chin-ups count your bodyweight plus any added weight, so log only the added weight (a weight close to your bodyweight or more is read as the total). Dumbbell, machine, cable and single leg exercises are left out, because their loads do not compare well.</li>
          <li>The result is divided by your bodyweight and adjusted for body size: strength grows with about the 2/3 power of bodyweight, so the ratio is multiplied by (your bodyweight / 83 kg)^(1/3) for men, or / 63 kg for women.</li>
          <li>Score = 100 x your adjusted ratio / the median ratio of drug tested, unequipped powerlifters of the same sex. 100 means you match the typical competitive lifter.</li>
          <li>Medians for squat, bench and deadlift (18 to 35 years): men 2.28, 1.56 and 2.63 x bodyweight; women 1.72, 0.96 and 2.06. Age is applied from the same study's results by age band, flat from 18 to 35 and lower after that.</li>
          <li>Overhead press, row and pull-up have no published median in that study. Repwell estimates them as 0.65, 0.80 and 1.25 x the bench median. These three are less certain.</li>
          <li>Tiers: Beginner under 35, Novice 35, Intermediate 55, Advanced 75, Elite 95 and up. Overall score is the average of the lift types you have done.</li>
          <li>Balance = 100 x (1 - average distance from your mean score / mean score), using 3 or more lift types. A lift type more than 15% below your mean is marked as lagging.</li>
        </ol>
        <p className="muted small">
          Source: van den Hoek DJ et al. (2024), Normative data for the squat, bench press and deadlift exercises in powerlifting: data from 809,986 competition entries. Journal of Science and Medicine in Sport 27(10):734 to 742. Open access, CC BY 4.0. Tables 3 and 4.
        </p>
      </details>
    </Sheet>
  );
}

export function ProfileForm({ onDone }: { onDone?: () => void }) {
  const { profile = EMPTY, unit } = useSettings();
  const set = (patch: Partial<Profile>) => saveSettings({ profile: { ...profile, ...patch } });
  const year = new Date().getFullYear();
  return (
    <div className="card form">
      <label className="inline">
        <span>Bodyweight ({unit})</span>
        <NumberBox
          className="profile-num"
          label="Bodyweight"
          value={profile.bodyweightKg != null ? Number(formatWeight(profile.bodyweightKg, unit)) : null}
          onChange={(v) => set({ bodyweightKg: fromDisplay(v, unit) })}
        />
      </label>
      <label className="inline">
        <span>Year of birth</span>
        <NumberBox className="profile-num" label="Year of birth" value={profile.birthYear} onChange={(v) => set({ birthYear: v != null && v > 1900 && v <= year ? Math.round(v) : null })} />
      </label>
      <label className="inline">
        <span>Compare with</span>
        <select value={profile.sex ?? ''} onChange={(e) => set({ sex: (e.target.value || null) as Profile['sex'] })}>
          <option value="">Choose</option>
          <option value="male">Men's standards</option>
          <option value="female">Women's standards</option>
        </select>
      </label>
      <p className="muted small">
        Kept on this phone only. Update your bodyweight now and then; the score uses the current value.
        {profile.birthYear == null ? ' Without a year of birth the score assumes age 30.' : ''}
      </p>
      {onDone && profileReady(profile) && (
        <button className="btn primary block" onClick={onDone}>Done</button>
      )}
    </div>
  );
}

