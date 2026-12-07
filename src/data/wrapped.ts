import type { SQLiteDatabase } from 'expo-sqlite';

import { listActivityTotalsBetween, listBlocks, listRuns, listSetsBetween, listStepsBetween, listVisitYears, listWalksBetween } from '@/data/db';
import { addDays, daysBetween, startOfWeek, weekdayOf } from '@/data/schedule';
import type { Block, DailySteps, DayActivityTotal, DayWalks, LocalDate, LoggedRun, RunType, Weekday } from '@/data/types';
import { buildCatalog, totalVolume, type Catalog, type VolumeSet } from '@/data/volume';

export type WrappedDay = { date: LocalDate; strength: boolean; run: boolean; walk: boolean };

export type Wrapped = {
  year: string;
  /** Days with a strength session, run or walk. */
  activeDays: number;
  /** Every day from 1 January to the year's last day so far. */
  days: WrappedDay[];
  strength: {
    days: number;
    minutes: number;
    /** Full Monday-to-Sunday weeks inside the year so far, and how many had three or more strength days. */
    weeks: number;
    weeksAtThree: number;
    bestMonth: { month: number; days: number } | null;
    favouriteWeekday: Weekday | null;
  };
  /** Sets logged with weights and reps. Null when the year has none. */
  lifting: { sets: number; volume: number; since: LocalDate } | null;
  /**
   * The heaviest weight logged for each exercise, heaviest first, with the most reps done at it.
   * `perHand` marks a pair of dumbbells, logged as the weight of one.
   */
  lifts: { exercise: string; kg: number; reps: number; perHand: boolean }[];
  /** One run a day, as the recap counts them; `km` and `longestKm` take every run of the day. */
  runs: { count: number; km: number; minutes: number; longestKm: number; minutesByType: Record<RunType | 'untyped', number> };
  walks: { count: number; minutes: number; km: number };
  steps: { total: number; days: number; best: { date: LocalDate; steps: number } | null };
  visits: { count: number; byYear: { year: string; visits: number }[] };
};

const liftCount = 6;

/** Each exercise's heaviest set. Holds count seconds, not load, so they're left out. */
const heaviestLifts = (sets: VolumeSet[], catalog: Catalog): Wrapped['lifts'] => {
  const heaviest = new Map<string, { kg: number; reps: number }>();
  for (const set of sets) {
    if (set.weightKg <= 0 || set.reps <= 0 || catalog.get(set.exercise)?.measure === 'seconds') continue;
    const best = heaviest.get(set.exercise);
    if (!best || set.weightKg > best.kg || (set.weightKg === best.kg && set.reps > best.reps)) {
      heaviest.set(set.exercise, { kg: set.weightKg, reps: set.reps });
    }
  }
  return [...heaviest]
    .map(([exercise, best]) => ({ exercise, ...best, perHand: catalog.get(exercise)?.loading === 'pair' }))
    .sort((a, b) => b.kg - a.kg || b.reps - a.reps)
    .slice(0, liftCount);
};

/** The most common key, with ties going to the one seen first. */
const mostOf = <K>(keys: K[]) => {
  const counts = new Map<K, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  let best: [K, number] | null = null;
  for (const entry of counts) if (!best || entry[1] > best[1]) best = entry;
  return best;
};

/**
 * A year's training for the Wrapped cards, from 1 January to `today` or 31 December. Every input
 * covers only that span except `visitYears`, which holds every year so the gym card can compare
 * this one with the years before it.
 * Strength days count logged sets and watch strength sessions alike, as the recap does.
 */
export const buildWrapped = ({
  year,
  today,
  activity,
  runs,
  walks,
  steps,
  sets,
  visitYears,
  blocks,
}: {
  year: string;
  today: LocalDate;
  activity: DayActivityTotal[];
  runs: LoggedRun[];
  walks: DayWalks[];
  steps: DailySteps[];
  sets: VolumeSet[];
  visitYears: { year: string; visits: number }[];
  blocks: Block[];
}): Wrapped => {
  const catalog = buildCatalog(blocks);
  const start = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const end = today < yearEnd ? today : yearEnd;

  const strengthActivity = activity.filter((day) => day.kind === 'strength');
  const runActivity = activity.filter((day) => day.kind === 'run');
  const strengthDates = new Set([...strengthActivity.map((day) => day.date), ...sets.map((set) => set.date)]);
  const runDates = new Set(runs.map((run) => run.date));
  const walkDates = new Set(walks.filter((day) => day.walks > 0).map((day) => day.date));

  const days = Array.from({ length: Math.max(0, daysBetween(start, end) + 1) }, (_, index) => {
    const date = addDays(start, index);
    return { date, strength: strengthDates.has(date), run: runDates.has(date), walk: walkDates.has(date) };
  });

  const strengthDays = [...strengthDates].sort();
  // A week cut by 1 January or still running can't fairly be held to three sessions.
  const fullWeeks = new Set(days.filter((day) => weekdayOf(day.date) === 1 && addDays(day.date, 6) <= end).map((day) => day.date));
  const strengthByWeek = new Map<LocalDate, number>();
  for (const date of strengthDays) {
    const monday = startOfWeek(date);
    if (fullWeeks.has(monday)) strengthByWeek.set(monday, (strengthByWeek.get(monday) ?? 0) + 1);
  }
  const bestMonth = mostOf(strengthDays.map((date) => Number(date.slice(5, 7))));
  const favouriteWeekday = mostOf(strengthDays.map(weekdayOf));

  const minutesByType: Wrapped['runs']['minutesByType'] = { long: 0, speed: 0, easy: 0, untyped: 0 };
  for (const run of runs) minutesByType[run.runType ?? 'untyped'] += run.durationMin ?? 0;

  const bestSteps = steps.reduce<DailySteps | null>((best, day) => (!best || day.steps > best.steps ? day : best), null);

  return {
    year,
    activeDays: days.filter((day) => day.strength || day.run || day.walk).length,
    days,
    strength: {
      days: strengthDays.length,
      minutes: strengthActivity.reduce((sum, day) => sum + day.minutes, 0),
      weeks: fullWeeks.size,
      weeksAtThree: [...strengthByWeek.values()].filter((count) => count >= 3).length,
      bestMonth: bestMonth ? { month: bestMonth[0], days: bestMonth[1] } : null,
      favouriteWeekday: favouriteWeekday?.[0] ?? null,
    },
    lifting:
      sets.length > 0
        ? { sets: sets.length, volume: totalVolume(sets, catalog), since: sets.reduce((first, set) => (set.date < first ? set.date : first), sets[0].date) }
        : null,
    lifts: heaviestLifts(sets, catalog),
    runs: {
      count: runs.length,
      km: runActivity.reduce((sum, day) => sum + day.km, 0),
      // The same runs as the count and the run-type split, so the card's hours add up.
      minutes: runs.reduce((sum, run) => sum + (run.durationMin ?? 0), 0),
      longestKm: runActivity.reduce((longest, day) => Math.max(longest, day.longestKm), 0),
      minutesByType,
    },
    walks: {
      count: walks.reduce((sum, day) => sum + day.walks, 0),
      minutes: walks.reduce((sum, day) => sum + day.minutes, 0),
      km: walks.reduce((sum, day) => sum + day.km, 0),
    },
    steps: {
      total: steps.reduce((sum, day) => sum + day.steps, 0),
      days: steps.length,
      best: bestSteps ? { date: bestSteps.date, steps: bestSteps.steps } : null,
    },
    visits: { count: visitYears.find((entry) => entry.year === year)?.visits ?? 0, byYear: visitYears.filter((entry) => entry.year <= year) },
  };
};

/** Reads everything one year's Wrapped needs and builds it. */
export const loadWrapped = async (db: SQLiteDatabase, year: string, today: LocalDate) => {
  const start = `${year}-01-01`;
  const end = `${year}-12-31` < today ? `${year}-12-31` : today;
  const [blocks, activity, runs, walks, steps, sets, visitYears] = await Promise.all([
    listBlocks(db),
    listActivityTotalsBetween(db, start, end),
    listRuns(db, start, end),
    listWalksBetween(db, start, end),
    listStepsBetween(db, start, end),
    listSetsBetween(db, start, end),
    listVisitYears(db, today),
  ]);
  return buildWrapped({ year, today, activity, runs, walks, steps, sets, visitYears, blocks });
};

/** The Wrapped as the website stores it. GBS checks this shape in `src/server/titan.ts`. */
export type SiteWrapped = Omit<Wrapped, 'days' | 'lifting'> & {
  version: 1;
  generatedAt: string;
  /** The last day covered: today, or 31 December for a past year. */
  through: LocalDate;
  /** One digit a day from 1 January: 1 for strength, 2 for a run and 4 for a walk, added together. */
  days: string;
  lifting: { sets: number; volumeKg: number; since: LocalDate } | null;
};

// GBS refuses longer names; exercise names are typed by the user.
const maxNameLength = 80;

const oneDecimal = (value: number) => Math.round(value * 10) / 10;

export const toSiteWrapped = (wrapped: Wrapped, now: Date): SiteWrapped => ({
  version: 1,
  generatedAt: now.toISOString(),
  year: wrapped.year,
  through: wrapped.days.at(-1)?.date ?? `${wrapped.year}-01-01`,
  activeDays: wrapped.activeDays,
  days: wrapped.days.map((day) => (day.strength ? 1 : 0) + (day.run ? 2 : 0) + (day.walk ? 4 : 0)).join(''),
  strength: { ...wrapped.strength, minutes: Math.round(wrapped.strength.minutes) },
  lifting: wrapped.lifting && { sets: wrapped.lifting.sets, volumeKg: Math.round(wrapped.lifting.volume), since: wrapped.lifting.since },
  lifts: wrapped.lifts.map((lift) => ({ ...lift, exercise: lift.exercise.slice(0, maxNameLength) })),
  runs: {
    count: wrapped.runs.count,
    km: oneDecimal(wrapped.runs.km),
    minutes: Math.round(wrapped.runs.minutes),
    longestKm: oneDecimal(wrapped.runs.longestKm),
    minutesByType: {
      long: Math.round(wrapped.runs.minutesByType.long),
      speed: Math.round(wrapped.runs.minutesByType.speed),
      easy: Math.round(wrapped.runs.minutesByType.easy),
      untyped: Math.round(wrapped.runs.minutesByType.untyped),
    },
  },
  walks: { count: wrapped.walks.count, minutes: Math.round(wrapped.walks.minutes), km: oneDecimal(wrapped.walks.km) },
  steps: wrapped.steps,
  visits: wrapped.visits,
});
