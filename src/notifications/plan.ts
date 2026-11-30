import { runsLeft } from '@/data/runs';
import { addDays, blockOn, dayPlan, startOfWeek, toLocalDate } from '@/data/schedule';
import type { Away, Block, LocalDate, RunType } from '@/data/types';

export type NotificationSettings = {
  morning: boolean;
  runNudge: boolean;
  restTimer: boolean;
  /** When the morning reminder fires, in minutes after midnight. */
  morningAt: number;
};

export const defaultSettings: NotificationSettings = { morning: false, runNudge: false, restTimer: false, morningAt: 8 * 60 };

const isMinuteOfDay = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 24 * 60;

/** Reads the stored settings. Anything missing or malformed falls back to its default. */
export const parseSettings = (raw: string | null): NotificationSettings => {
  if (raw === null) return defaultSettings;
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return defaultSettings;
  }
  if (typeof stored !== 'object' || stored === null) return defaultSettings;
  const { morning, runNudge, restTimer, morningAt } = stored as Record<string, unknown>;
  return {
    morning: typeof morning === 'boolean' ? morning : defaultSettings.morning,
    runNudge: typeof runNudge === 'boolean' ? runNudge : defaultSettings.runNudge,
    restTimer: typeof restTimer === 'boolean' ? restTimer : defaultSettings.restTimer,
    morningAt: isMinuteOfDay(morningAt) ? morningAt : defaultSettings.morningAt,
  };
};

/** "08:00" */
export const formatClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The wall-clock moment `minutes` after local midnight on `date`. */
export const atTime = (date: LocalDate, minutes: number) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day, Math.floor(minutes / 60), minutes % 60);
};

export type PlannedNotification = { id: string; kind: 'morning' | 'runs'; fireAt: Date; title: string };

/** Morning reminders and the run nudge are planned this many days ahead, and replanned on every change. */
const horizonDays = 7;

/** Morning reminders for the coming week: one per planned session, none on rest or away days or outside a block. */
export const morningReminders = (blocks: Block[], away: Away[], now: Date, morningAt: number): PlannedNotification[] =>
  Array.from({ length: horizonDays }, (_, offset) => addDays(toLocalDate(now), offset)).flatMap((date) => {
    const block = blockOn(blocks, date);
    const plan = block && dayPlan(block, date, away);
    const fireAt = atTime(date, morningAt);
    if (plan?.kind !== 'session' || fireAt <= now) return [];
    return [{ id: `morning-${date}`, kind: 'morning' as const, fireAt, title: `Today: ${plan.session.title}` }];
  });

// Thursday evening leaves Friday to Sunday for the runs still open.
const nudgeWeekday = 4;
const nudgeAt = 18 * 60;

/** The Thursday evening the next run nudge belongs to: this week's, or next week's once it has passed. */
export const nextRunNudgeDate = (now: Date): LocalDate => {
  const thursday = addDays(startOfWeek(toLocalDate(now)), nudgeWeekday - 1);
  return atTime(thursday, nudgeAt) > now ? thursday : addDays(thursday, 7);
};

const runNames: Record<RunType, string> = { long: 'Long', speed: 'Speed', easy: 'Easy' };

/**
 * The run nudge for `nextRunNudgeDate(now)`, given that week's runs so far, or null when every run
 * slot is filled, or the day is away or outside a block.
 */
export const runNudge = (
  blocks: Block[],
  away: Away[],
  now: Date,
  weekRuns: { runType: RunType | null }[],
): PlannedNotification | null => {
  const date = nextRunNudgeDate(now);
  const block = blockOn(blocks, date);
  const plan = block && dayPlan(block, date, away);
  if (!block || !plan || plan.kind === 'away' || plan.kind === 'outside') return null;
  const left = runsLeft(block.runTargets, weekRuns);
  if (left.length === 0) return null;
  const count = `${left.length} ${left.length === 1 ? 'run' : 'runs'} left`;
  return {
    id: `runs-${date}`,
    kind: 'runs',
    fireAt: atTime(date, nudgeAt),
    title: `${count}: ${left.map((target) => runNames[target.type]).join(', ')}`,
  };
};

/** Every reminder and nudge the settings ask for, from what the database holds now. */
export const planNotifications = ({
  blocks,
  away,
  now,
  settings,
  weekRuns,
}: {
  blocks: Block[];
  away: Away[];
  now: Date;
  settings: NotificationSettings;
  /** Runs so far in the week of `nextRunNudgeDate(now)`. */
  weekRuns: { runType: RunType | null }[];
}) => {
  const nudge = settings.runNudge ? runNudge(blocks, away, now, weekRuns) : null;
  return [...(settings.morning ? morningReminders(blocks, away, now, settings.morningAt) : []), ...(nudge ? [nudge] : [])];
};

/** Identifiers of notifications `planNotifications` owns, so replanning never cancels the rest timer. */
export const isPlannedId = (id: string) => id.startsWith('morning-') || id.startsWith('runs-');
