import { plannedSets } from '@/data/progression';
import type { DayPlan } from '@/data/schedule';
import type { EvidenceKind, LocalDate } from '@/data/types';

/**
 * What happened on a day, strongest proof first:
 * - `trained`: sets were logged, or a watch or Strava recorded a strength session
 * - `visited`: the gym recorded a check-in, but no session was logged
 * - `missed`: a planned session day in the past with no proof at all
 * - `planned`: a session day today or in the future, nothing yet
 * - `none`: no session planned and nothing recorded (rest, away, outside the block)
 */
export type StrengthStatus = 'trained' | 'visited' | 'missed' | 'planned' | 'none';

export type DayAttendance = { strength: StrengthStatus; ran: boolean; walked: boolean };

export type DayProof = { setCount: number; evidence: EvidenceKind[] };

const noProof: DayProof = { setCount: 0, evidence: [] };

export const dayAttendance = (plan: DayPlan, date: LocalDate, today: LocalDate, proof: DayProof = noProof): DayAttendance => {
  const ran = proof.evidence.includes('run');
  const walked = proof.evidence.includes('walk');
  // Training on a rest or away day still counts; it just wasn't asked for. A walk never does.
  if (proof.setCount > 0 || proof.evidence.includes('strength')) return { strength: 'trained', ran, walked };
  if (proof.evidence.includes('visit')) return { strength: 'visited', ran, walked };
  if (plan.kind !== 'session') return { strength: 'none', ran, walked };
  return { strength: date < today ? 'missed' : 'planned', ran, walked };
};

/**
 * Whether the day's session is finished: every planned set is logged in Titan. A watch's strength
 * session doesn't count, since it often syncs before the sets are typed in, and sets logged and
 * the app closed mid-session leave it open to pick up again.
 */
export const sessionDone = (plan: DayPlan, titanSets: number) => {
  if (plan.kind !== 'session') return false;
  const planned = plan.session.exercises.reduce((total, exercise) => total + plannedSets(exercise, plan.phase), 0);
  return titanSets >= planned;
};

/** Before a day's proof has loaded: never "missed", just what the plan asks for. */
export const pendingAttendance = (plan: DayPlan): DayAttendance => ({
  strength: plan.kind === 'session' ? 'planned' : 'none',
  ran: false,
  walked: false,
});

const strengthWords: Record<StrengthStatus, string | null> = {
  trained: 'trained',
  visited: 'gym visit, nothing logged',
  missed: 'missed',
  planned: null,
  none: null,
};

/** The words a screen reader adds to a day's label for what happened, if anything. */
export const attendanceWords = (attendance: DayAttendance) =>
  [strengthWords[attendance.strength], attendance.ran && 'ran', attendance.walked && 'walked'].filter(Boolean).join(', ');

/**
 * A week is on plan once every planned session day has been matched by a trained day, as the
 * recap's streak counts it. Training on a rest day stands in for a missed one; a gym visit with
 * nothing logged doesn't. A week with nothing planned is never on plan.
 */
export const isWeekOnPlan = (days: { plan: DayPlan; attendance: DayAttendance }[]) => {
  const planned = days.filter((day) => day.plan.kind === 'session').length;
  const trained = days.filter((day) => day.attendance.strength === 'trained').length;
  return planned > 0 && trained >= planned;
};

/** Groups per-day set counts and evidence kinds by date, for looking up one day's proof at a time. */
export const proofByDate = (
  sets: { date: LocalDate; count: number }[],
  evidence: { date: LocalDate; kind: EvidenceKind }[],
): Map<LocalDate, DayProof> => {
  const byDate = new Map<LocalDate, DayProof>();
  const entry = (date: LocalDate) => {
    const existing = byDate.get(date);
    if (existing) return existing;
    const created: DayProof = { setCount: 0, evidence: [] };
    byDate.set(date, created);
    return created;
  };
  for (const set of sets) entry(set.date).setCount += set.count;
  for (const row of evidence) entry(row.date).evidence.push(row.kind);
  return byDate;
};
