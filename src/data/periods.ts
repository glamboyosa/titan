import { addDays, blockOn, dayOfMonth, dayPlan, daysBetween, startOfWeek, weekdayOf } from '@/data/schedule';
import type { Away, Block, DailySteps, DayWalks, EvidenceKind, LocalDate, LoggedRun, RunType } from '@/data/types';
import { buildCatalog, setVolume, type Catalog, type SetSource } from '@/data/volume';

export type PeriodKind = 'day' | 'week' | 'month' | 'year';

/** A calendar span, both ends inclusive. Weeks run Monday to Sunday. */
export type Period = { kind: PeriodKind; start: LocalDate; end: LocalDate };

const pad = (value: number) => String(value).padStart(2, '0');

const lastOfMonth = (year: number, month: number) => {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(days)}`;
};

export const periodContaining = (kind: PeriodKind, date: LocalDate): Period => {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  switch (kind) {
    case 'day':
      return { kind, start: date, end: date };
    case 'week': {
      const start = startOfWeek(date);
      return { kind, start, end: addDays(start, 6) };
    }
    case 'month':
      return { kind, start: `${year}-${pad(month)}-01`, end: lastOfMonth(year, month) };
    case 'year':
      return { kind, start: `${year}-01-01`, end: `${year}-12-31` };
  }
};

/** The period `steps` periods away: -1 is the one before, 1 the one after. */
export const shiftPeriod = (period: Period, steps: number): Period => {
  switch (period.kind) {
    case 'day':
      return periodContaining('day', addDays(period.start, steps));
    case 'week':
      return periodContaining('week', addDays(period.start, steps * 7));
    case 'month': {
      const months = Number(period.start.slice(0, 4)) * 12 + Number(period.start.slice(5, 7)) - 1 + steps;
      return periodContaining('month', `${Math.floor(months / 12)}-${pad((months % 12) + 1)}-01`);
    }
    case 'year':
      return periodContaining('year', `${Number(period.start.slice(0, 4)) + steps}-01-01`);
  }
};

export const periodDays = (period: Period) =>
  Array.from({ length: daysBetween(period.start, period.end) + 1 }, (_, index) => addDays(period.start, index));

/**
 * One exercise's sets on one day from one source, summed in SQL (`listSetTotalsBetween`).
 * `rawVolume` is weight × reps before the pair and unilateral doubling, which needs the catalog.
 * `heaviestKg` and `bestE1rm` cover only sets with load and reps, and are null without any.
 */
export type SetTotal = {
  date: LocalDate;
  exercise: string;
  source: SetSource;
  sets: number;
  rawVolume: number;
  heaviestKg: number | null;
  bestE1rm: number | null;
};

/** An exercise's best Titan set before a date, from `listTitanBestsBefore`. */
export type EarlierBest = { exercise: string; heaviestKg: number; bestE1rm: number };

export type PeriodEvidence = { date: LocalDate; kind: EvidenceKind };

export type PeriodPr = { exercise: string; heaviestKg: number | null; e1rm: number | null };

export type Bar = { start: LocalDate; volume: number };

export type PeriodRecap = {
  sessionsDone: number;
  /** Strength sessions the blocks planned in the period. Days before any block plan nothing. */
  sessionsPlanned: number;
  volume: number;
  /** Null when the previous period lifted nothing, so there is no change to show. */
  volumeChange: number | null;
  sets: number;
  prs: PeriodPr[];
  gymVisits: number;
  runs: number;
  runMinutes: Record<RunType | 'untyped', number>;
  /** Steps over the days Garmin recorded any; `days` is how many, for the daily average. */
  steps: { total: number; days: number };
  walks: { count: number; minutes: number; km: number };
  topExercises: { exercise: string; volume: number; sets: number }[];
  /** Volume by day in a week, by week in a month, by month in a year; empty for a day. */
  bars: Bar[];
  empty: boolean;
};

const topExerciseCount = 5;

// The pair and unilateral doubling is linear, so it applies to the summed weight × reps as one set.
const volumeOf = (total: SetTotal, catalog: Catalog) =>
  setVolume({ weightKg: total.rawVolume, reps: 1 }, catalog.get(total.exercise));

const barStarts = (period: Period): LocalDate[] => {
  switch (period.kind) {
    case 'day':
      return [];
    case 'week':
      return periodDays(period);
    case 'month': {
      // Each Monday-to-Sunday week that touches the month, starting on its first day inside the month.
      const starts: LocalDate[] = [];
      for (let monday = startOfWeek(period.start); monday <= period.end; monday = addDays(monday, 7)) {
        starts.push(monday < period.start ? period.start : monday);
      }
      return starts;
    }
    case 'year':
      return Array.from({ length: 12 }, (_, index) => `${period.start.slice(0, 4)}-${pad(index + 1)}-01`);
  }
};

const barFor = (period: Period, date: LocalDate) => {
  switch (period.kind) {
    case 'week':
      return date;
    case 'month': {
      const monday = startOfWeek(date);
      return monday < period.start ? period.start : monday;
    }
    default:
      return `${date.slice(0, 7)}-01`;
  }
};

/**
 * New PRs in a period: days whose best Titan set beat every earlier Titan set, on heaviest weight,
 * e1RM or both, walked in date order so a log inside the period also raises the bar. An
 * exercise's first ever log sets its baseline instead. Holds carry no load to compare. Each
 * exercise reports its best improvement in the period.
 */
const periodPrs = (totals: SetTotal[], earlier: EarlierBest[], catalog: Catalog): PeriodPr[] => {
  const bests = new Map(earlier.map((best) => [best.exercise, { heaviestKg: best.heaviestKg, bestE1rm: best.bestE1rm }]));
  const prs = new Map<string, PeriodPr>();
  const days = totals
    .filter((total) => total.source === 'titan' && catalog.get(total.exercise)?.measure !== 'seconds')
    .sort((a, b) => a.date.localeCompare(b.date));
  for (const { exercise, heaviestKg, bestE1rm } of days) {
    if (heaviestKg === null || bestE1rm === null) continue;
    const previous = bests.get(exercise);
    if (previous) {
      const heavier = heaviestKg > previous.heaviestKg;
      const stronger = bestE1rm > previous.bestE1rm;
      const pr = prs.get(exercise);
      if (heavier || stronger) {
        prs.set(exercise, {
          exercise,
          heaviestKg: heavier ? heaviestKg : (pr?.heaviestKg ?? null),
          e1rm: stronger ? bestE1rm : (pr?.e1rm ?? null),
        });
      }
    }
    bests.set(exercise, {
      heaviestKg: Math.max(previous?.heaviestKg ?? 0, heaviestKg),
      bestE1rm: Math.max(previous?.bestE1rm ?? 0, bestE1rm),
    });
  }
  return [...prs.values()];
};

/**
 * The numbers for one day, week, month or year. Every input covers only `period`, except
 * `previousTotals` (the period it is compared with) and `earlierBests` (all Titan history
 * before the period starts). Garmin sets add to volume and sessions but never set a PR.
 */
export const buildPeriodRecap = ({
  period,
  totals,
  previousTotals,
  earlierBests,
  evidence,
  runs,
  steps,
  walks,
  blocks,
  away,
}: {
  period: Period;
  totals: SetTotal[];
  previousTotals: SetTotal[];
  earlierBests: EarlierBest[];
  evidence: PeriodEvidence[];
  runs: LoggedRun[];
  steps: DailySteps[];
  walks: DayWalks[];
  blocks: Block[];
  away: Away[];
}): PeriodRecap => {
  const catalog = buildCatalog(blocks);
  const volume = totals.reduce((sum, total) => sum + volumeOf(total, catalog), 0);
  const previousVolume = previousTotals.reduce((sum, total) => sum + volumeOf(total, catalog), 0);

  const sessionDates = new Set([
    ...totals.map((total) => total.date),
    ...evidence.filter((row) => row.kind === 'strength').map((row) => row.date),
  ]);

  const sessionsPlanned = periodDays(period).filter((date) => {
    const block = blockOn(blocks, date);
    return block !== null && dayPlan(block, date, away).kind === 'session';
  }).length;

  const runMinutes: PeriodRecap['runMinutes'] = { long: 0, speed: 0, easy: 0, untyped: 0 };
  for (const run of runs) runMinutes[run.runType ?? 'untyped'] += run.durationMin ?? 0;

  const byExercise = new Map<string, { volume: number; sets: number }>();
  const byBar = new Map(barStarts(period).map((start) => [start, 0]));
  for (const total of totals) {
    const totalVolume = volumeOf(total, catalog);
    const entry = byExercise.get(total.exercise) ?? { volume: 0, sets: 0 };
    byExercise.set(total.exercise, { volume: entry.volume + totalVolume, sets: entry.sets + total.sets });
    const bar = barFor(period, total.date);
    if (byBar.has(bar)) byBar.set(bar, byBar.get(bar)! + totalVolume);
  }

  const gymVisits = new Set(evidence.filter((row) => row.kind === 'visit').map((row) => row.date)).size;
  const sets = totals.reduce((sum, total) => sum + total.sets, 0);

  return {
    sessionsDone: sessionDates.size,
    sessionsPlanned,
    volume,
    volumeChange: previousVolume > 0 ? volume - previousVolume : null,
    sets,
    prs: periodPrs(totals, earlierBests, catalog),
    gymVisits,
    runs: runs.length,
    runMinutes,
    steps: { total: steps.reduce((sum, day) => sum + day.steps, 0), days: steps.length },
    walks: {
      count: walks.reduce((sum, day) => sum + day.walks, 0),
      minutes: walks.reduce((sum, day) => sum + day.minutes, 0),
      km: walks.reduce((sum, day) => sum + day.km, 0),
    },
    topExercises: [...byExercise]
      .map(([exercise, entry]) => ({ exercise, ...entry }))
      .sort((a, b) => b.volume - a.volume || b.sets - a.sets)
      .slice(0, topExerciseCount),
    bars: [...byBar].map(([start, barVolume]) => ({ start, volume: barVolume })),
    empty: sets === 0 && evidence.length === 0 && runs.length === 0,
  };
};

export const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "November 2026" */
export const formatMonth = (date: LocalDate) => `${monthNames[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

/** The short name under a bar: weekday letter, the week's first day in the month, or month initial. */
export const barLabel = (kind: PeriodKind, start: LocalDate) => {
  if (kind === 'week') return ['M', 'T', 'W', 'T', 'F', 'S', 'S'][weekdayOf(start) - 1];
  if (kind === 'month') return String(dayOfMonth(start));
  return monthNames[Number(start.slice(5, 7)) - 1].charAt(0);
};
