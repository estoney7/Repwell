import type { Schedule, Template, Workout } from './types';
import { programQueue } from './workouts';

export interface PlanDay {
  date: Date;
  kind: 'train' | 'rest' | 'done';
  template?: Template;
  workout?: Workout;
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sameDay = (a: Date, b: Date) => startOfDay(a).getTime() === startOfDay(b).getTime();

function programList(templates: Template[], program: string) {
  return templates.filter((t) => t.program === program && !t.archived).sort((a, b) => (a.programOrder ?? 0) - (b.programOrder ?? 0));
}

/**
 * Plans the next `days` days from today. Interval mode follows the program's own
 * advice: if a day is missed, just pick up where you left off, so the plan always
 * counts from the last workout actually done rather than from a fixed calendar.
 */
export function planDays(schedule: Schedule, templates: Template[], workouts: Workout[], today = new Date(), days = 7): PlanDay[] {
  if (schedule.mode === 'off') return [];
  // No program picked yet: use the first one there is.
  const program = schedule.program ?? templates.filter((t) => t.program && !t.archived).sort((a, b) => a.program!.localeCompare(b.program!))[0]?.program;
  if (!program) return [];
  const list = programList(templates, program);
  if (!list.length) return [];
  const done = workouts
    .filter((w) => w.endedAt && w.templateId && list.some((t) => t.id === w.templateId))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const last = done[done.length - 1];
  const t0 = startOfDay(today);
  const out: PlanDay[] = [];

  // Upcoming days in order; days done early this round are already left out.
  const queue = programQueue(templates, workouts, program);
  let qi = 0;
  let next = queue[0];
  const advance = () => {
    qi++;
    next = queue[qi] ?? list[(qi - queue.length) % list.length];
  };

  const doneToday = last && sameDay(new Date(last.startedAt), t0) ? last : undefined;
  let nextTrain: Date;
  if (schedule.mode === 'interval') {
    const gap = Math.max(1, Math.round(schedule.intervalDays));
    nextTrain = last ? addDays(startOfDay(new Date(last.startedAt)), gap) : t0;
    if (nextTrain < t0) nextTrain = t0;
    for (let i = 0; i < days; i++) {
      const d = addDays(t0, i);
      if (i === 0 && doneToday) {
        out.push({ date: d, kind: 'done', workout: doneToday, template: list.find((t) => t.id === doneToday.templateId) });
        continue;
      }
      if (d.getTime() === nextTrain.getTime()) {
        out.push({ date: d, kind: 'train', template: next });
        advance();
        nextTrain = addDays(d, gap);
      } else out.push({ date: d, kind: 'rest' });
    }
  } else {
    const wd = new Set(schedule.weekdays);
    for (let i = 0; i < days; i++) {
      const d = addDays(t0, i);
      if (i === 0 && doneToday) {
        out.push({ date: d, kind: 'done', workout: doneToday, template: list.find((t) => t.id === doneToday.templateId) });
        continue;
      }
      if (wd.has(d.getDay())) {
        out.push({ date: d, kind: 'train', template: next });
        advance();
      } else out.push({ date: d, kind: 'rest' });
    }
  }
  return out;
}
