import { describe, expect, it } from '@jest/globals';

import { initializeDatabase, insertSet, listSetTotalsBetween, listTitanBestsBefore, upsertEvidence } from '@/data/db';
import { buildPeriodRecap, periodContaining, shiftPeriod, type Period, type SetTotal } from '@/data/periods';
import { titanBuild } from '@/data/titan-build';
import { openTestDatabase } from '@/integrations/test-utils';

const total = (date: string, exercise: string, rawVolume: number, overrides: Partial<SetTotal> = {}): SetTotal => ({
  date,
  exercise,
  source: 'titan',
  sets: 3,
  rawVolume,
  heaviestKg: 20,
  bestE1rm: 26,
  ...overrides,
});

const recap = (period: Period, overrides: Partial<Parameters<typeof buildPeriodRecap>[0]> = {}) =>
  buildPeriodRecap({
    period,
    totals: [],
    previousTotals: [],
    earlierBests: [],
    evidence: [],
    runs: [],
    steps: [],
    walks: [],
    blocks: [titanBuild],
    away: [],
    ...overrides,
  });

describe('period boundaries', () => {
  it('runs weeks Monday to Sunday, also across a month and a year', () => {
    expect(periodContaining('week', '2026-11-30')).toEqual({ kind: 'week', start: '2026-11-30', end: '2026-12-06' });
    expect(periodContaining('week', '2026-11-29')).toEqual({ kind: 'week', start: '2026-11-23', end: '2026-11-29' });
    expect(periodContaining('week', '2027-01-01')).toEqual({ kind: 'week', start: '2026-12-28', end: '2027-01-03' });
  });

  it('ends months on their last day, leap years included', () => {
    expect(periodContaining('month', '2026-11-30')).toEqual({ kind: 'month', start: '2026-11-01', end: '2026-11-30' });
    expect(periodContaining('month', '2028-02-10').end).toBe('2028-02-29');
    expect(periodContaining('month', '2026-02-10').end).toBe('2026-02-28');
  });

  it('steps to the previous and next period of the same kind', () => {
    expect(shiftPeriod(periodContaining('day', '2026-12-01'), -1).start).toBe('2026-11-30');
    expect(shiftPeriod(periodContaining('week', '2026-11-30'), -1).start).toBe('2026-11-23');
    expect(shiftPeriod(periodContaining('month', '2026-01-15'), -1)).toEqual({ kind: 'month', start: '2025-12-01', end: '2025-12-31' });
    expect(shiftPeriod(periodContaining('month', '2026-12-15'), 1).start).toBe('2027-01-01');
    expect(shiftPeriod(periodContaining('month', '2026-01-31'), 1)).toEqual({ kind: 'month', start: '2026-02-01', end: '2026-02-28' });
    expect(shiftPeriod(periodContaining('year', '2026-06-01'), -11)).toEqual({ kind: 'year', start: '2015-01-01', end: '2015-12-31' });
  });
});

describe('buildPeriodRecap', () => {
  const week = periodContaining('week', '2026-11-23');

  it('reports an empty period as empty, with the plan still counted', () => {
    const result = recap(week);
    expect(result.empty).toBe(true);
    expect(result.sessionsDone).toBe(0);
    // Titan Build plans Monday, Tuesday, Thursday and Friday.
    expect(result.sessionsPlanned).toBe(4);
    expect(result.volume).toBe(0);
    expect(result.volumeChange).toBeNull();
    expect(result.bars.map((bar) => bar.volume)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('plans nothing before any block or on away days', () => {
    expect(recap(periodContaining('year', '2019-03-01')).sessionsPlanned).toBe(0);
    const away = [{ id: 1, startDate: '2026-11-23', endDate: '2026-11-24', note: '' }];
    expect(recap(week, { away }).sessionsPlanned).toBe(2);
  });

  it('doubles pair and unilateral volume and compares it with the previous period', () => {
    const result = recap(week, {
      // Incline dumbbell press is a pair, Flat chest press is single.
      totals: [total('2026-11-23', 'Incline dumbbell press', 600), total('2026-11-27', 'Flat chest press', 1000)],
      previousTotals: [total('2026-11-16', 'Flat chest press', 1500)],
    });
    expect(result.volume).toBe(2200);
    expect(result.volumeChange).toBe(700);
    expect(result.sessionsDone).toBe(2);
    expect(result.bars.map((bar) => bar.volume)).toEqual([1200, 0, 0, 0, 1000, 0, 0]);
    expect(result.topExercises.map((entry) => entry.exercise)).toEqual(['Incline dumbbell press', 'Flat chest press']);
  });

  it('groups a month into Monday weeks that start inside the month', () => {
    const november = periodContaining('month', '2026-11-10');
    const result = recap(november, {
      totals: [total('2026-11-01', 'Leg press', 100), total('2026-11-02', 'Leg press', 200), total('2026-11-30', 'Leg press', 50)],
    });
    expect(result.bars).toEqual([
      { start: '2026-11-01', volume: 100 },
      { start: '2026-11-02', volume: 200 },
      { start: '2026-11-09', volume: 0 },
      { start: '2026-11-16', volume: 0 },
      { start: '2026-11-23', volume: 0 },
      { start: '2026-11-30', volume: 50 },
    ]);
  });

  it('groups a year by month', () => {
    const result = recap(periodContaining('year', '2026-05-01'), { totals: [total('2026-03-09', 'Leg press', 400)] });
    expect(result.bars).toHaveLength(12);
    expect(result.bars[2]).toEqual({ start: '2026-03-01', volume: 400 });
  });

  it('counts a PR only when it beats earlier Titan history, never from Garmin or a first log', () => {
    const result = recap(week, {
      totals: [
        total('2026-11-23', 'Leg press', 3000, { heaviestKg: 120, bestE1rm: 150 }),
        total('2026-11-23', 'Calf raise', 1000, { heaviestKg: 50, bestE1rm: 60 }),
        total('2026-11-24', 'Hip thrust', 2000, { heaviestKg: 100, bestE1rm: 130 }),
        total('2026-11-24', 'Seated leg curl', 900, { source: 'garmin', heaviestKg: 90, bestE1rm: 120 }),
      ],
      earlierBests: [
        { exercise: 'Leg press', heaviestKg: 110, bestE1rm: 155 },
        { exercise: 'Calf raise', heaviestKg: 50, bestE1rm: 60 },
        { exercise: 'Seated leg curl', heaviestKg: 40, bestE1rm: 50 },
      ],
    });
    expect(result.prs).toEqual([{ exercise: 'Leg press', heaviestKg: 120, e1rm: null }]);
  });

  it('counts a PR that beats a first log made earlier in the same period', () => {
    const november = periodContaining('month', '2026-11-10');
    const result = recap(november, {
      totals: [
        total('2026-11-09', 'Leg press', 1800, { heaviestKg: 60, bestE1rm: 76 }),
        total('2026-11-02', 'Leg press', 1200, { heaviestKg: 50, bestE1rm: 63 }),
        total('2026-11-16', 'Leg press', 1500, { heaviestKg: 55, bestE1rm: 80 }),
      ],
    });
    expect(result.prs).toEqual([{ exercise: 'Leg press', heaviestKg: 60, e1rm: 80 }]);
  });

  it('doubles unilateral volume and gives holds no volume and no PR', () => {
    const result = recap(week, {
      totals: [
        // Single-arm cable triceps pushdown is unilateral; Side plank is a hold.
        total('2026-11-27', 'Single-arm cable triceps pushdown', 360),
        total('2026-11-26', 'Side plank', 90, { heaviestKg: 10, bestE1rm: 40 }),
      ],
      earlierBests: [{ exercise: 'Side plank', heaviestKg: 5, bestE1rm: 10 }],
    });
    expect(result.volume).toBe(720);
    expect(result.prs).toEqual([]);
  });

  it('counts visits once a day, runs by type, and watch sessions as done', () => {
    const result = recap(week, {
      evidence: [
        { date: '2026-11-23', kind: 'visit' },
        { date: '2026-11-23', kind: 'visit' },
        { date: '2026-11-26', kind: 'strength' },
        { date: '2026-11-28', kind: 'run' },
      ],
      runs: [
        { date: '2026-11-28', runType: 'long', durationMin: 42 },
        { date: '2026-11-29', runType: null, durationMin: 20 },
      ],
    });
    expect(result.gymVisits).toBe(1);
    expect(result.sessionsDone).toBe(1);
    expect(result.runs).toBe(2);
    expect(result.runMinutes).toEqual({ long: 42, speed: 0, easy: 0, untyped: 20 });
    expect(result.empty).toBe(false);
  });
});

describe('period queries', () => {
  it('sums sets per day and exercise in SQL, and finds earlier Titan bests', async () => {
    const { db } = openTestDatabase();
    await initializeDatabase(db);
    await insertSet(db, { date: '2026-11-16', exercise: 'Leg press', setIndex: 0, weightKg: 100, reps: 10 });
    await insertSet(db, { date: '2026-11-23', exercise: 'Leg press', setIndex: 0, weightKg: 110, reps: 8 });
    await insertSet(db, { date: '2026-11-23', exercise: 'Leg press', setIndex: 1, weightKg: 0, reps: 12 });
    await upsertEvidence(db, {
      date: '2026-11-23',
      source: 'gymmaster',
      kind: 'visit',
      runType: null,
      externalId: 'v1',
      durationMin: null,
      distanceKm: null,
    });

    expect(await listSetTotalsBetween(db, '2026-11-23', '2026-11-29')).toEqual([
      { date: '2026-11-23', exercise: 'Leg press', source: 'titan', sets: 2, rawVolume: 880, heaviestKg: 110, bestE1rm: 110 * (1 + 8 / 30) },
    ]);
    expect(await listTitanBestsBefore(db, '2026-11-23')).toEqual([
      { exercise: 'Leg press', heaviestKg: 100, bestE1rm: 100 * (1 + 10 / 30) },
    ]);
  });
});

describe('steps in a period recap', () => {
  it('totals the steps and counts the days that have any', () => {
    const week = { kind: 'week' as const, start: '2026-11-23', end: '2026-11-29' };
    const result = recap(week, {
      steps: [
        { date: '2026-11-23', steps: 9120, goal: 8000 },
        { date: '2026-11-24', steps: 4880, goal: 8000 },
      ],
    });
    expect(result.steps).toEqual({ total: 14000, days: 2 });
  });
});

describe('walks in a period recap', () => {
  it('adds up each day’s walks', () => {
    const week = periodContaining('week', '2026-11-30');
    expect(
      recap(week, {
        walks: [
          { date: '2026-11-30', walks: 2, minutes: 50, km: 4 },
          { date: '2026-12-02', walks: 1, minutes: 20, km: 1.5 },
        ],
      }).walks,
    ).toEqual({ count: 3, minutes: 70, km: 5.5 });
  });
});
