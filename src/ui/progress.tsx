import { useMemo, useState } from 'react';
import { epley1RM, formatWeight, isWorkingSet, toDisplay, weekStart, workoutVolumeKg } from '../lib/calc';
import type { Workout } from '../lib/types';
import { useExercises, useSettings } from './common';
import { ExercisePicker } from './exercisePicker';
import { TrendChart } from './exercises';

const WEEK = 7 * 86400000;

function Bars({ values, labels, format, caption }: { values: number[]; labels: string[]; format: (v: number) => string; caption: string }) {
  const max = Math.max(1, ...values);
  return (
    <figure className="bars">
      <div className="bars-row">
        {values.map((v, i) => (
          <div key={i} className="bar-col" title={`${labels[i]}: ${format(v)}`}>
            <div className="bar-val small">{v ? format(v) : ''}</div>
            <div className="bar" style={{ height: `${(v / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="bars-row labels">
        {labels.map((l, i) => (
          <div key={i} className="small muted">{i % 2 === values.length % 2 ? '' : l}</div>
        ))}
      </div>
      <figcaption className="muted small">{caption}</figcaption>
    </figure>
  );
}

type Metric = '1rm' | 'heaviest' | 'volume' | 'reps';
const METRIC_LABEL: Record<Metric, string> = { '1rm': 'Best estimated 1RM per session', heaviest: 'Heaviest set per session', volume: 'Total volume per session', reps: 'Most reps in a set per session' };

export function Progress({ workouts }: { workouts: Workout[] }) {
  const { unit } = useSettings();
  const { byId } = useExercises();
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [metric, setMetric] = useState<Metric>('1rm');
  const [picking, setPicking] = useState(false);

  const weeks = 12;
  const { counts, volume, labels } = useMemo(() => {
    const start = weekStart(new Date()).getTime() - (weeks - 1) * WEEK;
    const counts = Array(weeks).fill(0), volume = Array(weeks).fill(0);
    for (const w of workouts) {
      const i = Math.floor((new Date(w.startedAt).getTime() - start) / WEEK);
      if (i < 0 || i >= weeks) continue;
      counts[i]++;
      volume[i] += toDisplay(workoutVolumeKg(w), unit) ?? 0;
    }
    const labels = Array.from({ length: weeks }, (_, i) => { const d = new Date(start + i * WEEK); return `${d.getMonth() + 1}/${d.getDate()}`; });
    return { counts, volume, labels };
  }, [workouts, unit]);

  // Exercises done most often, as quick picks.
  const top = useMemo(() => {
    const n = new Map<string, number>();
    for (const w of workouts) for (const e of w.entries) if (e.sets.some(isWorkingSet)) n.set(e.exerciseId, (n.get(e.exerciseId) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id]) => id);
  }, [workouts]);
  const selected = exerciseId ?? top[0] ?? null;

  const points = useMemo(() => {
    if (!selected) return [];
    return workouts
      .map((w) => {
        let v = 0;
        for (const e of w.entries)
          if (e.exerciseId === selected)
            for (const s of e.sets)
              if (isWorkingSet(s)) {
                const kg = s.weightKg ?? 0;
                if (metric === '1rm') v = Math.max(v, epley1RM(kg, s.reps) ?? 0);
                else if (metric === 'heaviest') v = Math.max(v, kg);
                else if (metric === 'volume') v += kg * s.reps!;
                else v = Math.max(v, s.reps!);
              }
        return { t: new Date(w.startedAt).getTime(), v: metric === 'reps' ? v : Number(formatWeight(v, unit)) };
      })
      .filter((p) => p.v > 0)
      .sort((a, b) => a.t - b.t);
  }, [workouts, selected, metric, unit]);

  if (!workouts.length) return <p className="muted">Charts appear once you have finished workouts.</p>;
  return (
    <div>
      <h3>Workouts per week</h3>
      <Bars values={counts} labels={labels} format={(v) => String(v)} caption="Last 12 weeks, Monday to Sunday" />
      <h3>Volume per week</h3>
      <Bars values={volume} labels={labels} format={(v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v)))} caption={`Weight x reps of working sets, in ${unit}`} />
      <h3>Exercise progress</h3>
      <div className="chips wrap">
        {top.map((id) => (
          <button key={id} className={`chip ${id === selected ? 'on' : ''}`} onClick={() => setExerciseId(id)}>{byId.get(id)?.name ?? 'Unknown'}</button>
        ))}
        <button className="chip" onClick={() => setPicking(true)}>Other...</button>
      </div>
      {selected && (
        <>
          <p><strong>{byId.get(selected)?.name}</strong></p>
          <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)} aria-label="Chart measure">
            {(Object.keys(METRIC_LABEL) as Metric[]).map((m) => <option key={m} value={m}>{METRIC_LABEL[m]}</option>)}
          </select>
          {points.length < 2 ? <p className="muted small">Needs at least 2 sessions of this exercise.</p> : <TrendChart points={points} unit={metric === 'reps' ? 'reps' : unit} label={METRIC_LABEL[metric]} />}
        </>
      )}
      {picking && <ExercisePicker single title="Chart an exercise" onClose={() => setPicking(false)} onPick={([id]) => { setExerciseId(id); setPicking(false); }} />}
    </div>
  );
}
