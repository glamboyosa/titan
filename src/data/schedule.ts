import type { Away, Block, LocalDate, Phase, SessionTemplate, Weekday } from '@/data/types';

const dayMs = 86_400_000;

// Dates are compared as UTC midnights so a daylight-saving shift never turns a day into 23 or 25 hours.
const toUtc = (date: LocalDate) => {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
};

/** Checks a route parameter before it is used as a date. */
export const isLocalDate = (value: unknown): value is LocalDate => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

export const toLocalDate = (date: Date): LocalDate =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0'))
    .join('-');

const fromUtc = (ms: number): LocalDate => new Date(ms).toISOString().slice(0, 10);

export const addDays = (date: LocalDate, days: number) => fromUtc(toUtc(date) + days * dayMs);

export const daysBetween = (from: LocalDate, to: LocalDate) => Math.round((toUtc(to) - toUtc(from)) / dayMs);

export const weekdayOf = (date: LocalDate): Weekday => {
  const day = new Date(toUtc(date)).getUTCDay();
  return (day === 0 ? 7 : day) as Weekday;
};

/** Monday of the week containing `date`. */
export const startOfWeek = (date: LocalDate) => addDays(date, 1 - weekdayOf(date));

export const weekdayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const dayOfMonth = (date: LocalDate) => Number(date.slice(8, 10));

const monthName = (date: LocalDate) => monthNames[Number(date.slice(5, 7)) - 1];

export const weekdayName = (date: LocalDate) => weekdayNames[weekdayOf(date) - 1];

/** "Mon 30 Nov" */
export const formatDay = (date: LocalDate) =>
  `${weekdayName(date)} ${dayOfMonth(date)} ${monthName(date)}`;

/** "Dec 4–7", or "Dec 30 – Jan 2" across months. */
export const formatRange = (start: LocalDate, end: LocalDate) => {
  if (start === end) return `${monthName(start)} ${dayOfMonth(start)}`;
  return start.slice(0, 7) === end.slice(0, 7)
    ? `${monthName(start)} ${dayOfMonth(start)}–${dayOfMonth(end)}`
    : `${monthName(start)} ${dayOfMonth(start)} – ${monthName(end)} ${dayOfMonth(end)}`;
};

export type DayPlan =
  | { kind: 'outside' }
  | { kind: 'away'; week: number; phase: Phase; away: Away }
  | { kind: 'rest'; week: number; phase: Phase }
  | { kind: 'session'; week: number; phase: Phase; session: SessionTemplate };

/** Resolves what the block asks for on a date. Away dates replace the session but keep the week and phase. */
export const dayPlan = (block: Block, date: LocalDate, away: Away[]): DayPlan => {
  const offset = daysBetween(block.startDate, date);
  if (offset < 0 || offset >= block.weeks * 7) return { kind: 'outside' };

  const week = Math.floor(offset / 7) + 1;
  const phase = block.phases.find((entry) => entry.fromWeek <= week && week <= entry.toWeek);
  if (!phase) throw new Error(`Block "${block.id}" has no phase for week ${week}`);

  const trip = away.find((entry) => entry.startDate <= date && date <= entry.endDate);
  if (trip) return { kind: 'away', week, phase, away: trip };

  const session = block.sessions.find((entry) => entry.weekday === weekdayOf(date));
  return session ? { kind: 'session', week, phase, session } : { kind: 'rest', week, phase };
};

/**
 * Planned sessions between two dates, inclusive, each judged by the block that plans that day.
 * Used to show what an away trip skips.
 */
export const sessionsBetween = (blockFor: (date: LocalDate) => Block | null, start: LocalDate, end: LocalDate) =>
  Array.from({ length: daysBetween(start, end) + 1 }, (_, offset) => addDays(start, offset)).filter((date) => {
    const block = blockFor(date);
    return block !== null && dayPlan(block, date, []).kind === 'session';
  }).length;

/** The last day a block plans. */
export const blockEnd = (block: Block) => addDays(block.startDate, block.weeks * 7 - 1);

/**
 * The block that plans a date: of the blocks whose range contains it, the one that started last.
 * `blocks` come most recently accepted first (`listBlocks`), so of two with the same start the newer wins.
 */
export const blockOn = (blocks: Block[], date: LocalDate) =>
  blocks.reduce<Block | null>(
    (winner, block) =>
      block.startDate <= date && date <= blockEnd(block) && (!winner || block.startDate > winner.startDate)
        ? block
        : winner,
    null,
  );

/** The block that takes over next after `date`, or null when nothing is scheduled later. */
export const nextBlock = (blocks: Block[], date: LocalDate) => {
  const starts = blocks.map((block) => block.startDate).filter((start) => start > date);
  if (starts.length === 0) return null;
  return blockOn(blocks, starts.reduce((earliest, start) => (start < earliest ? start : earliest)));
};

/**
 * The block screens frame `today` with: the one planning it, else the last one to end before it,
 * else the next one to start.
 */
export const currentBlock = (blocks: Block[], today: LocalDate) =>
  blockOn(blocks, today) ??
  blocks
    .filter((block) => blockEnd(block) < today)
    .reduce<Block | null>((latest, block) => (!latest || blockEnd(block) > blockEnd(latest) ? block : latest), null) ??
  nextBlock(blocks, today);
