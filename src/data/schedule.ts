import type { Away, Block, LocalDate, Phase, SessionMove, SessionTemplate, Weekday } from '@/data/types';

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
  | { kind: 'rest'; week: number; phase: Phase; movedTo?: LocalDate }
  | { kind: 'session'; week: number; phase: Phase; session: SessionTemplate; movedFrom?: LocalDate };

/**
 * Resolves what the block asks for on a date. Away dates replace the session but keep the week and
 * phase. A moved session shows on the day it moved to, and the day it left becomes a rest day.
 */
export const dayPlan = (block: Block, date: LocalDate, away: Away[]): DayPlan => {
  const offset = daysBetween(block.startDate, date);
  if (offset < 0 || offset >= block.weeks * 7) return { kind: 'outside' };

  const week = Math.floor(offset / 7) + 1;
  const phase = block.phases.find((entry) => entry.fromWeek <= week && week <= entry.toWeek);
  if (!phase) throw new Error(`Block "${block.id}" has no phase for week ${week}`);

  const trip = away.find((entry) => entry.startDate <= date && date <= entry.endDate);
  if (trip) return { kind: 'away', week, phase, away: trip };

  const moves = block.moves ?? [];
  const arriving = moves.find((move) => move.to === date);
  if (arriving) {
    const session = block.sessions.find((entry) => entry.weekday === weekdayOf(arriving.from));
    if (session) return { kind: 'session', week, phase, session, movedFrom: arriving.from };
  }
  const leaving = moves.find((move) => move.from === date);
  if (leaving) return { kind: 'rest', week, phase, movedTo: leaving.to };

  const session = block.sessions.find((entry) => entry.weekday === weekdayOf(date));
  return session ? { kind: 'session', week, phase, session } : { kind: 'rest', week, phase };
};

// The gym is shut on Sundays, so a shifted session lands Monday to Saturday.
const lastGymWeekday = 6;

/**
 * The block's moves after the session on `from` shifts to `to`, or null when it can't. A session
 * already on `to` is pushed to the next day, and so on, until one lands on a free day. Away days are
 * skipped. Null when the push runs past Saturday, or would move a session off a day in `logged`
 * (days with sets logged, whose session is already under way or done).
 */
export const shiftSession = (
  block: Block,
  away: Away[],
  from: LocalDate,
  to: LocalDate,
  logged: Set<LocalDate>,
): SessionMove[] | null => {
  const weekStart = startOfWeek(from);
  const days = Array.from({ length: lastGymWeekday }, (_, index) => addDays(weekStart, index));
  const isAway = (date: LocalDate) => dayPlan(block, date, away).kind === 'away';
  if (to === from || !days.includes(to) || isAway(to) || isAway(from) || logged.has(from)) return null;

  // Each day's session, named by the day the block first planned it. Read without away dates, so a
  // session moved onto a day later marked away keeps its move.
  const holders = new Map(
    days.map((date) => {
      const plan = dayPlan(block, date, []);
      return [date, plan.kind === 'session' ? (plan.movedFrom ?? date) : null] as const;
    }),
  );
  const shifted = new Map(holders);
  let carried = shifted.get(from) ?? null;
  if (!carried) return null;
  shifted.set(from, null);
  for (let date = to; carried; date = addDays(date, 1)) {
    if (!days.includes(date)) return null;
    if (isAway(date)) continue;
    const pushed: LocalDate | null = shifted.get(date) ?? null;
    shifted.set(date, carried);
    carried = pushed;
  }
  if (days.some((date) => shifted.get(date) !== holders.get(date) && logged.has(date))) return null;

  const otherWeeks = (block.moves ?? []).filter((move) => !days.includes(move.from));
  const thisWeek = days.flatMap((date) => {
    const original = shifted.get(date);
    return original && original !== date ? [{ from: original, to: date }] : [];
  });
  return [...otherWeeks, ...thisWeek];
};

/** The days from today to Saturday that the session on `from` can shift to. */
export const shiftTargets = (block: Block, away: Away[], from: LocalDate, today: LocalDate, logged: Set<LocalDate>) =>
  Array.from({ length: lastGymWeekday }, (_, index) => addDays(startOfWeek(from), index)).filter(
    (date) => date >= today && shiftSession(block, away, from, date, logged) !== null,
  );

/**
 * The days a session already logged on `from` can shift to with its sets: later days this week, up
 * to today. For a session done today but logged under its planned day. Past weeks stay as they are.
 * `logged` leaves out `from`, since its sets move too.
 */
export const loggedShiftTargets = (block: Block, away: Away[], from: LocalDate, today: LocalDate, logged: Set<LocalDate>) =>
  startOfWeek(from) === startOfWeek(today)
    ? shiftTargets(block, away, from, addDays(from, 1), logged).filter((date) => date <= today)
    : [];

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
