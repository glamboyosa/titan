import { addDays, daysBetween, dayPlan, formatDay, formatRange, sessionsBetween, startOfWeek, toLocalDate, weekdayOf } from '@/data/schedule';
import { titanBuild } from '@/data/titan-build';
import type { Away } from '@/data/types';

const noAway: Away[] = [];

describe('date helpers', () => {
  it('formats a Date as a local YYYY-MM-DD string', () => {
    expect(toLocalDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });

  it('counts whole days across a month and year boundary', () => {
    expect(daysBetween('2026-12-28', '2027-01-04')).toBe(7);
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
  });

  it('finds the Monday of a week, including from a Sunday', () => {
    expect(startOfWeek('2026-12-06')).toBe('2026-11-30');
    expect(startOfWeek('2026-11-30')).toBe('2026-11-30');
    expect(startOfWeek('2027-01-01')).toBe('2026-12-28');
  });

  it('formats days and ranges for labels', () => {
    expect(formatDay('2026-11-30')).toBe('Mon 30 Nov');
    expect(formatRange('2026-12-04', '2026-12-07')).toBe('Dec 4–7');
    expect(formatRange('2026-12-30', '2027-01-02')).toBe('Dec 30 – Jan 2');
    expect(formatRange('2026-12-30', '2027-12-02')).toBe('Dec 30 – Dec 2');
  });

  it('numbers weekdays from Monday as 1 to Sunday as 7', () => {
    expect(weekdayOf('2026-11-30')).toBe(1);
    expect(weekdayOf('2026-12-06')).toBe(7);
  });
});

describe('dayPlan for Titan Build', () => {
  it("puts Monday 30 Nov in week 3 with Chest + Triceps and the week 3 phase", () => {
    const plan = dayPlan(titanBuild, '2026-11-30', noAway);
    expect(plan).toMatchObject({ kind: 'session', week: 3, phase: { rirMin: 1, rirMax: 3 } });
    expect(plan.kind === 'session' && plan.session.title).toBe('Chest + Triceps');
  });

  it('treats Wednesday as a rest day inside the block', () => {
    expect(dayPlan(titanBuild, '2026-12-02', noAway)).toMatchObject({ kind: 'rest', week: 3 });
  });

  it('starts on day one and ends after the last day of week 8', () => {
    expect(dayPlan(titanBuild, '2026-11-15', noAway).kind).toBe('outside');
    expect(dayPlan(titanBuild, '2026-11-16', noAway)).toMatchObject({ kind: 'session', week: 1 });
    expect(dayPlan(titanBuild, '2027-01-10', noAway)).toMatchObject({ kind: 'rest', week: 8 });
    expect(dayPlan(titanBuild, '2027-01-11', noAway).kind).toBe('outside');
  });

  it('marks week 8 as the deload', () => {
    expect(dayPlan(titanBuild, '2027-01-04', noAway)).toMatchObject({ kind: 'session', phase: { deload: true } });
  });

  it('lets away dates override a planned session, inclusive of both ends', () => {
    const away: Away[] = [{ id: 1, startDate: '2026-12-04', endDate: '2026-12-07', note: 'Trip' }];
    expect(dayPlan(titanBuild, '2026-12-04', away)).toMatchObject({ kind: 'away', week: 3, away: { note: 'Trip' } });
    expect(dayPlan(titanBuild, '2026-12-07', away).kind).toBe('away');
    expect(dayPlan(titanBuild, '2026-12-08', away).kind).toBe('session');
  });
});

describe('sessionsBetween', () => {
  it('counts planned sessions in an away trip, inclusive of both ends', () => {
    // Fri 4 Dec to Mon 7 Dec: Friday's and Monday's sessions.
    expect(sessionsBetween(titanBuild, '2026-12-04', '2026-12-07')).toBe(2);
  });

  it('ignores days outside the block', () => {
    expect(sessionsBetween(titanBuild, '2027-01-08', '2027-01-20')).toBe(1);
  });
});

describe('Titan Build seed', () => {
  it('has a phase for every week, with no gaps or overlaps', () => {
    const covered = titanBuild.phases.flatMap((phase) =>
      Array.from({ length: phase.toWeek - phase.fromWeek + 1 }, (_, index) => phase.fromWeek + index),
    );
    expect(covered).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
