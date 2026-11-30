import { addDays, blockOn, dayPlan } from '@/data/schedule';
import type { Away, Block, ExerciseTemplate, LocalDate, LoggedRun, RunType } from '@/data/types';

export type ExerciseInfo = Pick<ExerciseTemplate, 'loading' | 'measure' | 'muscleGroup'>;

/** Exercise names to how they load, from every block. A name in several blocks keeps its first entry. */
export type Catalog = Map<string, ExerciseInfo>;

export type SetSource = 'titan' | 'garmin';

/** One logged set as the volume and recap math reads it. */
export type VolumeSet = { date: LocalDate; exercise: string; weightKg: number; reps: number; source: SetSource };

export const buildCatalog = (blocks: Block[]): Catalog => {
  const catalog: Catalog = new Map();
  for (const exercise of blocks.flatMap((block) => block.sessions.flatMap((session) => session.exercises))) {
    if (!catalog.has(exercise.name)) catalog.set(exercise.name, exercise);
  }
  return catalog;
};

/**
 * Weight × reps, doubled for `pair` and `unilateral` because the user logs one hand and one side.
 * Holds count no volume. An exercise outside every block (a Garmin name with no Titan match)
 * counts as recorded.
 */
export const setVolume = (set: Pick<VolumeSet, 'weightKg' | 'reps'>, info: ExerciseInfo | undefined) => {
  if (info?.measure === 'seconds') return 0;
  const sides = info && info.loading !== 'single' ? 2 : 1;
  return set.weightKg * set.reps * sides;
};

export const totalVolume = (sets: VolumeSet[], catalog: Catalog) =>
  sets.reduce((sum, set) => sum + setVolume(set, catalog.get(set.exercise)), 0);

/** Epley estimated one-rep max. */
export const epley = (weightKg: number, reps: number) => weightKg * (1 + reps / 30);

export type Best = { weightKg: number; e1rm: number; e1rmSet: { weightKg: number; reps: number } };

/**
 * Heaviest weight and best e1RM per exercise. Only sets logged in Titan count: Garmin can't tell
 * arms apart. Holds and bodyweight sets have no load to compare, so they never set a best.
 */
export const bestsByExercise = (sets: VolumeSet[], catalog: Catalog) => {
  const bests = new Map<string, Best>();
  for (const set of sets) {
    if (set.source !== 'titan' || set.weightKg <= 0 || set.reps <= 0) continue;
    if (catalog.get(set.exercise)?.measure === 'seconds') continue;
    const e1rm = epley(set.weightKg, set.reps);
    const best = bests.get(set.exercise);
    bests.set(set.exercise, {
      weightKg: Math.max(best?.weightKg ?? 0, set.weightKg),
      ...(best && best.e1rm >= e1rm ? { e1rm: best.e1rm, e1rmSet: best.e1rmSet } : { e1rm, e1rmSet: { weightKg: set.weightKg, reps: set.reps } }),
    });
  }
  return bests;
};

export type Pr = { exercise: string; heaviestKg: number | null; e1rm: { value: number; weightKg: number; reps: number } | null };

/**
 * Exercises where this session beat every earlier Titan session on heaviest weight, e1RM or both.
 * The first time an exercise is logged sets its baseline rather than a PR.
 */
export const findPrs = (session: VolumeSet[], earlier: VolumeSet[], catalog: Catalog): Pr[] => {
  const before = bestsByExercise(earlier, catalog);
  return [...bestsByExercise(session, catalog)].flatMap(([exercise, now]) => {
    const previous = before.get(exercise);
    if (!previous) return [];
    const heavier = now.weightKg > previous.weightKg;
    const stronger = now.e1rm > previous.e1rm;
    if (!heavier && !stronger) return [];
    return [
      {
        exercise,
        heaviestKg: heavier ? now.weightKg : null,
        e1rm: stronger ? { value: now.e1rm, ...now.e1rmSet } : null,
      },
    ];
  });
};

export type SessionSummary = {
  durationMin: number | null;
  volume: number;
  previousVolume: number | null;
  setsDone: number;
  setsPlanned: number;
  prs: Pr[];
};

/**
 * The numbers shown after "Finish session". Duration runs from the first set to the last, so it
 * is null until two sets exist. `previous` is the last session of the same template, if any.
 */
export const summarizeSession = ({
  sets,
  completedAt,
  previous,
  earlier,
  setsPlanned,
  catalog,
}: {
  sets: VolumeSet[];
  completedAt: string[];
  previous: VolumeSet[] | null;
  earlier: VolumeSet[];
  setsPlanned: number;
  catalog: Catalog;
}): SessionSummary => {
  const times = completedAt.map((time) => Date.parse(time)).sort((a, b) => a - b);
  return {
    durationMin: times.length >= 2 ? Math.round((times.at(-1)! - times[0]) / 60_000) : null,
    volume: totalVolume(sets, catalog),
    previousVolume: previous && previous.length > 0 ? totalVolume(previous, catalog) : null,
    setsDone: sets.length,
    setsPlanned,
    prs: findPrs(sets, earlier, catalog),
  };
};

export type RecapEvidence = { date: LocalDate; source: string; kind: 'strength' | 'run' | 'visit' };

export type Recap = {
  volume: number;
  sessions: number;
  gymVisits: number;
  runs: number;
  runMinutes: Record<RunType | 'untyped', number>;
  bestLifts: (Best & { exercise: string })[];
  topMuscle: { group: string; sets: number } | null;
  longestStreak: number;
  topMonth: { month: number; volume: number } | null;
};

const bestLiftCount = 5;

/**
 * Longest run of consecutive block weeks where strength sessions met the plan. Away days drop
 * out of a week's plan, and a week with nothing planned neither counts nor breaks the streak.
 * The week in progress only counts once it is hit.
 */
const longestWeekStreak = (blocks: Block[], away: Away[], sessionDates: Set<LocalDate>, year: string, today: LocalDate) => {
  const weeks = blocks
    .flatMap((block) =>
      Array.from({ length: block.weeks }, (_week, index) => {
        const start = addDays(block.startDate, index * 7);
        // A week another block took over is judged by that block's plan, once.
        if (blockOn(blocks, start) !== block) return null;
        const days = Array.from({ length: 7 }, (_day, offset) => addDays(start, offset));
        const planned = days.filter((date) => dayPlan(block, date, away).kind === 'session').length;
        const done = days.filter((date) => sessionDates.has(date)).length;
        return { start, end: days[6], planned, done };
      }),
    )
    .filter((week) => week !== null)
    .filter((week) => week.start.startsWith(year) && week.start <= today && week.planned > 0)
    .sort((a, b) => a.start.localeCompare(b.start));

  let longest = 0;
  let current = 0;
  for (const week of weeks) {
    if (week.done >= week.planned) {
      current += 1;
      longest = Math.max(longest, current);
    } else if (week.end < today) {
      current = 0;
    }
  }
  return longest;
};

/** The year-end numbers. Garmin sets add to volume and sessions; best lifts use Titan sets only. */
export const buildRecap = ({
  year,
  today,
  sets,
  evidence,
  runs,
  blocks,
  away,
}: {
  year: string;
  today: LocalDate;
  sets: VolumeSet[];
  evidence: RecapEvidence[];
  runs: LoggedRun[];
  blocks: Block[];
  away: Away[];
}): Recap => {
  const inYear = <T extends { date: LocalDate }>(rows: T[]) => rows.filter((row) => row.date.startsWith(year));
  const yearSets = inYear(sets);
  const yearEvidence = inYear(evidence);
  const yearRuns = inYear(runs);
  const catalog = buildCatalog(blocks);

  const sessionDates = new Set([
    ...yearSets.map((set) => set.date),
    ...yearEvidence.filter((row) => row.kind === 'strength').map((row) => row.date),
  ]);

  const runMinutes: Recap['runMinutes'] = { long: 0, speed: 0, easy: 0, untyped: 0 };
  for (const run of yearRuns) runMinutes[run.runType ?? 'untyped'] += run.durationMin ?? 0;

  const muscleSets = new Map<string, number>();
  const monthVolume = new Map<number, number>();
  for (const set of yearSets) {
    const info = catalog.get(set.exercise);
    if (info) muscleSets.set(info.muscleGroup, (muscleSets.get(info.muscleGroup) ?? 0) + 1);
    const month = Number(set.date.slice(5, 7));
    monthVolume.set(month, (monthVolume.get(month) ?? 0) + setVolume(set, info));
  }
  const [topGroup] = [...muscleSets].sort((a, b) => b[1] - a[1]);
  const [topMonth] = [...monthVolume].filter(([, volume]) => volume > 0).sort((a, b) => b[1] - a[1]);

  return {
    volume: totalVolume(yearSets, catalog),
    sessions: sessionDates.size,
    gymVisits: new Set(yearEvidence.filter((row) => row.kind === 'visit').map((row) => row.date)).size,
    runs: yearRuns.length,
    runMinutes,
    bestLifts: [...bestsByExercise(yearSets, catalog)]
      .map(([exercise, best]) => ({ exercise, ...best }))
      .sort((a, b) => b.e1rm - a.e1rm)
      .slice(0, bestLiftCount),
    topMuscle: topGroup ? { group: topGroup[0], sets: topGroup[1] } : null,
    longestStreak: longestWeekStreak(blocks, away, sessionDates, year, today),
    topMonth: topMonth ? { month: topMonth[0], volume: topMonth[1] } : null,
  };
};
