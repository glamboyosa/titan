import type { Away, Block, LocalDate, Phase, SessionTemplate, Weekday } from '@/data/types';

const dayMs = 86_400_000;

// Dates are compared as UTC midnights so a daylight-saving shift never turns a day into 23 or 25 hours.
const toUtc = (date: LocalDate) => {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
};

export const toLocalDate = (date: Date): LocalDate =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0'))
    .join('-');

export const daysBetween = (from: LocalDate, to: LocalDate) => Math.round((toUtc(to) - toUtc(from)) / dayMs);

export const weekdayOf = (date: LocalDate): Weekday => {
  const day = new Date(toUtc(date)).getUTCDay();
  return (day === 0 ? 7 : day) as Weekday;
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
