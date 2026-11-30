import { attendanceWords, dayAttendance, pendingAttendance, proofByDate } from '@/data/attendance';
import { dayPlan } from '@/data/schedule';
import { titanBuild } from '@/data/titan-build';

const today = '2026-11-30';
const plan = (date: string) => dayPlan(titanBuild, date, []);

describe('dayAttendance', () => {
  it('marks a past session day with logged sets as trained', () => {
    expect(dayAttendance(plan('2026-11-27'), '2026-11-27', today, { setCount: 6, evidence: [] })).toEqual({
      strength: 'trained',
      ran: false,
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
    });
  });
});

describe('attendanceWords', () => {
  it('describes what happened for a screen reader, and says nothing for plain days', () => {
    expect(attendanceWords({ strength: 'visited', ran: true })).toBe('gym visit, nothing logged, ran');
    expect(attendanceWords({ strength: 'missed', ran: false })).toBe('missed');
    expect(attendanceWords({ strength: 'planned', ran: false })).toBe('');
  });
});

describe('pendingAttendance', () => {
  it('shows a past session day as planned, never missed, until its proof loads', () => {
    expect(pendingAttendance(plan('2026-11-23'))).toEqual({ strength: 'planned', ran: false });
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
