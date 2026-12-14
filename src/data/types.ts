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

/** The session the block plans on `from` happens on `to` instead, in the same week. */
export type SessionMove = { from: LocalDate; to: LocalDate };

export type Block = {
  id: string;
  name: string;
  startDate: LocalDate;
  weeks: number;
  phases: Phase[];
  sessions: SessionTemplate[];
  runTargets: RunTarget[];
  /** Sessions the user shifted to another day. Kept in the block so both phones and the site sync them. */
  moves?: SessionMove[];
};

export type Away = { id: number; startDate: LocalDate; endDate: LocalDate; note: string };

export type EvidenceSource = 'log' | 'garmin' | 'strava' | 'gymmaster' | 'manual';

export type EvidenceKind = 'strength' | 'run' | 'walk' | 'visit';

/** One piece of proof that a day was trained, as stored in the `evidence` table. */
export type Evidence = {
  date: LocalDate;
  source: EvidenceSource;
  kind: EvidenceKind;
  runType: RunType | null;
  externalId: string;
  durationMin: number | null;
  distanceKm: number | null;
  /** Steps to add to the day: a walk logged in Titan, or one Garmin has that no watch recorded. */
  steps?: number | null;
};

/** One day's run for this week's card: sources that report the same day merge into one. */
export type LoggedRun = { date: LocalDate; runType: RunType | null; durationMin: number | null };

/** A day's walks from one source, added up. */
export type DayWalks = { date: LocalDate; walks: number; minutes: number; km: number };

/** A day's step total from Garmin's daily summary, with the goal Garmin set for that day. */
export type DailySteps = { date: LocalDate; steps: number; goal: number | null };

/** A day's strength sessions or runs from one source, added up. `longestKm` is its longest single activity. */
export type DayActivityTotal = { date: LocalDate; kind: 'strength' | 'run'; minutes: number; km: number; longestKm: number };
