/** Calendar date in the user's local time, formatted `YYYY-MM-DD`. */
export type LocalDate = string;

/** ISO weekday: Monday is 1, Sunday is 7. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * How one logged set turns into volume. The user always logs the load in one hand (or on one
 * implement) and the reps for one side; `pair` and `unilateral` double it. See PRD "Volume and recap".
 */
export type Loading = 'single' | 'pair' | 'unilateral';

export type ExerciseTemplate = {
  name: string;
  muscleGroup: string;
  loading: Loading;
  sets: number;
  repMin: number;
  repMax: number;
  /** Planks and other holds count seconds instead of reps. */
  measure: 'reps' | 'seconds';
  restSec: number;
};

export type SessionTemplate = {
  weekday: Weekday;
  title: string;
  exercises: ExerciseTemplate[];
};

export type Phase = {
  fromWeek: number;
  toWeek: number;
  rirMin: number;
  rirMax: number;
  deload: boolean;
  note: string;
};

export type RunType = 'long' | 'speed' | 'easy';

export type RunTarget = { type: RunType; minMinutes: number; maxMinutes: number };

export type Block = {
  id: string;
  name: string;
  startDate: LocalDate;
  weeks: number;
  phases: Phase[];
  sessions: SessionTemplate[];
  runTargets: RunTarget[];
};

export type Away = { id: number; startDate: LocalDate; endDate: LocalDate; note: string };
