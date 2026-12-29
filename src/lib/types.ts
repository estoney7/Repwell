import type { Accent, Theme } from './theme';
// Core data model. Every stored record has a permanent id (UUID, or "lib:..." for
// library exercises) so backups, imports and any future sync never duplicate data.
// Weights are always stored in kilograms; the unit setting only changes display.

export interface RepRangeValue {
  low: number;
  high: number;
}

export type Unit = 'kg' | 'lb';
export type SetType = 'normal' | 'warmup' | 'drop' | 'failure';

export interface Exercise {
  id: string;
  name: string;
  category: string;
  equipment: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
  images: string[];
  source: 'library' | 'custom';
  /** For a custom exercise: the closest library exercise, whose photos and steps it shows. */
  baseId?: string;
  /** A retired custom exercise now replaced by this library exercise; imports use that one. */
  aliasOf?: string;
  notes?: string;
  archived?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface TemplateSet {
  reps: number | null;
  /** Seconds, for a timed exercise (2.47). */
  sec?: number | null;
  weightKg: number | null;
  rpe: number | null;
  type: SetType;
}

export interface TemplateItem {
  id: string;
  exerciseId: string;
  restSec: number;
  /** Items sharing a supersetId are done back to back, resting after the last one. */
  supersetId: string | null;
  notes: string;
  /** Free text target shown while lifting, e.g. "3 x 1-6, rest 2-5 min". */
  target?: string;
  /** Rep range set by hand, e.g. 6 to 8. When missing, the range in target is used. */
  repRange?: RepRangeValue | null;
  /** Counted in seconds (true) or reps (false). Unset: worked out, see lib/timed.ts. */
  timed?: boolean;
  sets: TemplateSet[];
}

export interface Template {
  id: string;
  name: string;
  notes: string;
  items: TemplateItem[];
  /** Templates in the same program run in programOrder; the app suggests the next one. */
  program?: string;
  programOrder?: number;
  createdAt: string;
  updatedAt: string;
  archived?: boolean;
}

export interface LoggedSet {
  id: string;
  type: SetType;
  weightKg: number | null;
  reps: number | null;
  /** Seconds held or carried, for a timed set (2.47). A set has either this or reps. */
  sec?: number | null;
  rpe: number | null;
  done: boolean;
  completedAt: string | null;
  /** Filled in from last time and not yet changed or ticked off. */
  carried?: boolean;
}

export interface WorkoutEntry {
  id: string;
  exerciseId: string;
  restSec: number;
  supersetId: string | null;
  notes: string;
  target?: string;
  repRange?: RepRangeValue | null;
  /** Counted in seconds instead of reps (2.47). */
  timed?: boolean;
  sets: LoggedSet[];
}

export interface Workout {
  id: string;
  name: string;
  templateId: string | null;
  gymId?: string | null;
  startedAt: string;
  endedAt: string | null;
  notes: string;
  entries: WorkoutEntry[];
  /** Started with lighter weights: after a break (comeback) or in a deload week. */
  eased?: 'comeback' | 'deload';
  updatedAt: string;
}

export interface GymProfile {
  id: string;
  name: string;
  /** Equipment types available, using the library's equipment names. Empty means everything. */
  equipment: string[];
  barKg: number;
  /** Plate sizes available, in kg, one entry per size (stored in kg like all weights). */
  platesKg: number[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface Schedule {
  /** off: no schedule. interval: train every N days (rolls forward if a day is missed). weekdays: fixed days. */
  mode: 'off' | 'interval' | 'weekdays';
  program: string | null;
  intervalDays: number;
  /** 0 = Sunday ... 6 = Saturday */
  weekdays: number[];
}

export const DEFAULT_SCHEDULE: Schedule = { mode: 'off', program: null, intervalDays: 2, weekdays: [1, 3, 5] };

export interface Settings {
  id: 'settings';
  unit: Unit;
  defaultRestSec: number;
  /** Smallest plate jump used to round suggestions, in the display unit. */
  weightStep: number;
  timerSound: boolean;
  keepAwake: boolean;
  /** Fold an exercise into one line once all its sets are ticked off. */
  collapseDone?: boolean;
  lastBackupAt: string | null;
  activeGymId: string | null;
  schedule?: Schedule;
  /** Name of the iPhone Shortcut that logs workouts to Apple Health; null hides the button. */
  healthShortcut?: string | null;
  /** Open the Health Shortcut straight after finishing a workout. */
  healthAuto?: boolean;
  /** The Shortcut has the date steps (2.47), so older workouts can be sent with their real start. */
  healthDated?: boolean;
  /** Used only for the strength score; kept on this device. */
  profile?: Profile;
  /** Decorative background behind the screens. */
  background?: Background;
  /** Main colour for buttons, ticks and highlights (see lib/theme.ts). */
  accent?: Accent;
  /** Dark (default), true black or light. */
  theme?: Theme;
  /** Offer a picture to share after a workout or a new record. */
  shareCard?: boolean;
  /** Measurements offered in the weigh in (keys of MEASURES, or 'bodyFat'). Default: waist only. */
  bodyMeasures?: string[];
  /** Last day (YYYY-MM-DD) of a deload week; workouts started until then are lighter. */
  deloadUntil?: string | null;
  /** Per exercise: how many times its weight counts in total lifted (2 = a pair of dumbbells). Unset uses the guess in lib/load.ts. */
  loadCount?: Record<string, 1 | 2>;
  /** Gym bag (3.3): what you carry and which workouts need it. Unset until you set it up. */
  bag?: Bag;
  updatedAt: string;
}
export interface BagItem {
  /** An id from KNOWN_GEAR in lib/bag.ts, or a new id for something you typed in. */
  id: string;
  name: string;
}
export interface Bag {
  items: BagItem[];
  /** By template id, then item id: your own choice where it differs from what was worked out. */
  picks: Record<string, Record<string, boolean>>;
}
export type Background = 'glow' | 'grid' | 'knurl' | 'tread' | 'rubber' | 'chalk' | 'aurora' | 'carbon' | 'brushed' | 'neon' | 'lights' | 'dust' | 'smoke' | 'concrete' | 'brick' | 'hex' | 'cage' | 'retro' | 'spot' | 'embers' | 'pulse' | 'lava' | 'rain' | 'radar' | 'waves' | 'beat' | 'plain';
export interface Profile {
  /** Which published standards to compare with: men's or women's. */
  sex: 'male' | 'female' | null;
  birthYear: number | null;
  bodyweightKg: number | null;
}

export const DEFAULT_SETTINGS: Settings = {
  id: 'settings',
  unit: 'lb',
  defaultRestSec: 120,
  weightStep: 5,
  timerSound: true,
  keepAwake: true,
  lastBackupAt: null,
  activeGymId: null,
  updatedAt: new Date(0).toISOString()
};
