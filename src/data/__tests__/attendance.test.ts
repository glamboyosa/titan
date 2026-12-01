import { attendanceWords, dayAttendance, isWeekOnPlan, pendingAttendance, proofByDate, sessionDone, type DayProof } from '@/data/attendance';
import { addDays, dayPlan } from '@/data/schedule';
import { titanBuild } from '@/data/titan-build';

const today = '2026-11-30';
const plan = (date: string) => dayPlan(titanBuild, date, []);

describe('dayAttendance', () => {
  it('marks a past session day with logged sets as trained', () => {
    expect(dayAttendance(plan('2026-11-27'), '2026-11-27', today, { setCount: 6, evidence: [] })).toEqual({
      strength: 'trained',
      ran: false,
      walked: false,
    });
  });

  it('counts a watch strength session as trained even without logged sets', () => {
    expect(dayAttendance(plan('2026-11-26'), '2026-11-26', today, { setCount: 0, evidence: ['strength'] }).strength).toBe('trained');
  });

  it('marks a gym check-in with no session as visited', () => {
    expect(dayAttendance(plan('2026-11-24'), '2026-11-24', today, { setCount: 0, evidence: ['visit'] }).strength).toBe('visited');
  });

  it('marks a past session day with no proof as missed', () => {
    expect(dayAttendance(plan('2026-11-23'), '2026-11-23', today).strength).toBe('missed');
  });

  it('keeps today and future session days as planned', () => {
    expect(dayAttendance(plan(today), today, today).strength).toBe('planned');
    expect(dayAttendance(plan('2026-12-03'), '2026-12-03', today).strength).toBe('planned');
  });

  it('never calls a rest day missed, but still credits training on it', () => {
    expect(dayAttendance(plan('2026-11-25'), '2026-11-25', today).strength).toBe('none');
    expect(dayAttendance(plan('2026-11-25'), '2026-11-25', today, { setCount: 0, evidence: ['visit'] }).strength).toBe('visited');
  });

  it('reports a run alongside the strength status', () => {
    expect(dayAttendance(plan('2026-11-25'), '2026-11-25', today, { setCount: 0, evidence: ['run'] })).toEqual({
      strength: 'none',
      ran: true,
      walked: false,
    });
  });

  it('marks a walk without counting it as training', () => {
    expect(dayAttendance(plan('2026-11-27'), '2026-11-27', today, { setCount: 0, evidence: ['walk'] })).toEqual({
      strength: 'missed',
      ran: false,
      walked: true,
    });
  });
});

describe('attendanceWords', () => {
  it('describes what happened for a screen reader, and says nothing for plain days', () => {
    expect(attendanceWords({ strength: 'visited', ran: true, walked: true })).toBe('gym visit, nothing logged, ran, walked');
    expect(attendanceWords({ strength: 'missed', ran: false, walked: false })).toBe('missed');
    expect(attendanceWords({ strength: 'planned', ran: false, walked: false })).toBe('');
  });
});

describe('pendingAttendance', () => {
  it('shows a past session day as planned, never missed, until its proof loads', () => {
    expect(pendingAttendance(plan('2026-11-23'))).toEqual({ strength: 'planned', ran: false, walked: false });
  });
});

describe('proofByDate', () => {
  it('counts sets and collects evidence kinds per day', () => {
    const proof = proofByDate(
      [{ date: '2026-11-27', count: 2 }],
      [
        { date: '2026-11-27', kind: 'visit' },
        { date: '2026-11-28', kind: 'run' },
      ],
    );
    expect(proof.get('2026-11-27')).toEqual({ setCount: 2, evidence: ['visit'] });
    expect(proof.get('2026-11-28')).toEqual({ setCount: 0, evidence: ['run'] });
    expect(proof.get('2026-11-29')).toBeUndefined();
  });
});

describe('isWeekOnPlan', () => {
  const weekStart = '2026-11-23';
  const week = (proofFor: (date: string, planned: boolean) => DayProof | undefined, away = []) =>
    Array.from({ length: 7 }, (_, index) => {
      const date = addDays(weekStart, index);
      const dayPlanned = dayPlan(titanBuild, date, away);
      return { plan: dayPlanned, attendance: dayAttendance(dayPlanned, date, today, proofFor(date, dayPlanned.kind === 'session')) };
    });
  const trained: DayProof = { setCount: 5, evidence: [] };

  it('is on plan when every planned session day was trained', () => {
    expect(isWeekOnPlan(week((_date, planned) => (planned ? trained : undefined)))).toBe(true);
  });

  it('is not on plan while a planned session is missing', () => {
    let skipped = false;
    const days = week((_date, planned) => {
      if (!planned) return undefined;
      if (!skipped) {
        skipped = true;
        return undefined;
      }
      return trained;
    });
    expect(isWeekOnPlan(days)).toBe(false);
  });

  it('is never on plan when nothing was planned', () => {
    const outside = Array.from({ length: 7 }, (_, index) => {
      const date = addDays('2020-01-06', index);
      const outsidePlan = dayPlan(titanBuild, date, []);
      return { plan: outsidePlan, attendance: dayAttendance(outsidePlan, date, today, trained) };
    });
    expect(isWeekOnPlan(outside)).toBe(false);
  });

  it('lets a rest-day session stand in for a missed one, but not a bare gym visit', () => {
    let first = true;
    const swapped = week((_date, planned) => {
      if (planned && first) {
        first = false;
        return undefined;
      }
      return trained;
    });
    expect(isWeekOnPlan(swapped)).toBe(true);
    const visitOnly = week((_date, planned) => (planned ? { setCount: 0, evidence: ['visit'] } : undefined));
    expect(isWeekOnPlan(visitOnly)).toBe(false);
  });
});

describe('sessionDone', () => {
  // Monday of week 3: Chest + Triceps, 13 planned sets.
  const monday = plan('2026-11-30');

  it('stays open while sets are still to log, so a session can be picked up again', () => {
    expect(sessionDone(monday, 0)).toBe(false);
    expect(sessionDone(monday, 12)).toBe(false);
  });

  it('is done once every planned set is logged in Titan', () => {
    expect(sessionDone(monday, 13)).toBe(true);
  });

  it('never applies to a rest day', () => {
    expect(sessionDone(plan('2026-12-02'), 20)).toBe(false);
  });
});
