import { describe, expect, it } from '@jest/globals';

import { addDays } from '@/data/schedule';
import { titanBuild } from '@/data/titan-build';
import type { LoggedRun } from '@/data/types';
import { buildCatalog, buildRecap, epley, findPrs, setVolume, summarizeSession, type VolumeSet } from '@/data/volume';

const catalog = buildCatalog([titanBuild]);

const set = (exercise: string, weightKg: number, reps: number, date = '2026-11-30', source: VolumeSet['source'] = 'titan'): VolumeSet => ({
  date,
  exercise,
  weightKg,
  reps,
  source,
});

const run = (date: string, runType: LoggedRun['runType'], durationMin: number): LoggedRun => ({ date, runType, durationMin });

// Titan Build trains Monday, Tuesday, Thursday and Friday.
const fullWeek = (monday: string) => [0, 1, 3, 4].map((offset) => set('Leg press', 100, 10, addDays(monday, offset)));

describe('setVolume', () => {
  it('counts weight × reps for single loading', () => {
    expect(setVolume({ weightKg: 100, reps: 10 }, catalog.get('Leg press'))).toBe(1000);
  });

  it('doubles pair and unilateral sets', () => {
    expect(setVolume({ weightKg: 22, reps: 8 }, catalog.get('Incline dumbbell press'))).toBe(352);
    expect(setVolume({ weightKg: 10, reps: 12 }, catalog.get('Single-arm cable triceps pushdown'))).toBe(240);
  });

  it('counts no volume for holds', () => {
    expect(setVolume({ weightKg: 5, reps: 30 }, catalog.get('Side plank'))).toBe(0);
  });

  it('counts an exercise outside the plan as recorded', () => {
    expect(setVolume({ weightKg: 60, reps: 5 }, undefined)).toBe(300);
  });
});

describe('epley', () => {
  it('estimates a one-rep max', () => {
    expect(epley(100, 10)).toBeCloseTo(133.33, 2);
    expect(epley(100, 0)).toBe(100);
  });
});

describe('findPrs', () => {
  const earlier = [set('Leg press', 100, 12, '2026-11-24'), set('Leg press', 100, 10, '2026-11-24')];

  it('flags a heavier weight and a better e1RM', () => {
    expect(findPrs([set('Leg press', 110, 10)], earlier, catalog)).toEqual([
      { exercise: 'Leg press', heaviestKg: 110, e1rm: { value: epley(110, 10), weightKg: 110, reps: 10 } },
    ]);
  });

  it('flags an e1RM PR alone when the weight holds but reps go up', () => {
    expect(findPrs([set('Leg press', 100, 13)], earlier, catalog)).toEqual([
      { exercise: 'Leg press', heaviestKg: null, e1rm: { value: epley(100, 13), weightKg: 100, reps: 13 } },
    ]);
  });

  it('has no PR the first time an exercise is logged, or when nothing improves', () => {
    expect(findPrs([set('Hip thrust', 80, 10)], earlier, catalog)).toEqual([]);
    expect(findPrs([set('Leg press', 100, 12)], earlier, catalog)).toEqual([]);
  });

  it('ignores Garmin sets on both sides, and holds', () => {
    expect(findPrs([set('Leg press', 200, 10, '2026-11-30', 'garmin')], earlier, catalog)).toEqual([]);
    expect(findPrs([set('Leg press', 101, 10)], [set('Leg press', 150, 10, '2026-11-20', 'garmin'), ...earlier], catalog))
      .toHaveLength(1);
    expect(findPrs([set('Side plank', 10, 40)], [set('Side plank', 5, 30, '2026-11-26')], catalog)).toEqual([]);
  });
});

describe('summarizeSession', () => {
  it('sums volume and compares it with the last session of the template', () => {
    const summary = summarizeSession({
      sets: [set('Leg press', 100, 10), set('Pallof press', 10, 12)],
      completedAt: ['2026-11-30T18:40:00Z', '2026-11-30T18:00:00Z'],
      previous: [set('Leg press', 100, 8, '2026-11-24')],
      earlier: [],
      setsPlanned: 15,
      catalog,
    });
    expect(summary).toEqual({ durationMin: 40, volume: 1240, previousVolume: 800, setsDone: 2, setsPlanned: 15, prs: [] });
  });

  it('has no duration or comparison before there is anything to compare', () => {
    const summary = summarizeSession({ sets: [], completedAt: [], previous: null, earlier: [], setsPlanned: 15, catalog });
    expect(summary).toMatchObject({ durationMin: null, volume: 0, previousVolume: null, setsDone: 0 });
  });
});

describe('buildRecap', () => {
  const recap = buildRecap({
    year: '2026',
    today: '2026-12-31',
    sets: [
      set('Leg press', 100, 10, '2026-11-16'),
      set('Incline dumbbell press', 24, 8, '2026-11-17'),
      set('Leg press', 120, 8, '2026-12-01'),
      set('Leg press', 200, 10, '2026-03-02', 'garmin'),
      set('Leg press', 999, 1, '2025-12-30'),
    ],
    evidence: [
      { date: '2026-11-19', source: 'strava', kind: 'strength' },
      { date: '2026-11-20', source: 'gymmaster', kind: 'visit' },
      { date: '2022-05-01', source: 'gymmaster', kind: 'visit' },
    ],
    runs: [run('2026-11-18', 'long', 40), run('2026-11-21', 'easy', 20), run('2026-11-22', null, 15)],
    blocks: [titanBuild],
    away: [],
  });

  it('totals volume, sessions, visits and runs within the year', () => {
    expect(recap.volume).toBe(1000 + 24 * 8 * 2 + 960 + 2000);
    expect(recap.sessions).toBe(5);
    expect(recap.gymVisits).toBe(1);
    expect(recap.runs).toBe(3);
    expect(recap.runMinutes).toEqual({ long: 40, speed: 0, easy: 20, untyped: 15 });
  });

  it('ranks best lifts by e1RM from Titan sets only', () => {
    expect(recap.bestLifts.map((lift) => [lift.exercise, lift.weightKg])).toEqual([
      ['Leg press', 120],
      ['Incline dumbbell press', 24],
    ]);
  });

  it('finds the most-trained muscle group and the biggest month', () => {
    expect(recap.topMuscle).toEqual({ group: 'quads', sets: 3 });
    expect(recap.topMonth).toEqual({ month: 3, volume: 2000 });
  });

  it('counts consecutive weeks that hit every planned session', () => {
    const streak = buildRecap({
      year: '2026',
      today: '2026-12-20',
      sets: [...fullWeek('2026-11-16'), ...fullWeek('2026-11-23'), ...fullWeek('2026-12-07')],
      evidence: [],
      runs: [],
      blocks: [titanBuild],
      // The week of Nov 30 is all away: it neither counts nor breaks the streak.
      away: [{ id: 1, startDate: '2026-11-30', endDate: '2026-12-06', note: '' }],
    });
    expect(streak.longestStreak).toBe(3);
  });

  it('counts each week once when a later block takes over', () => {
    // A copy of Titan Build from Nov 30 replaces its weeks 3–8; each week should count once.
    const takeover = { ...titanBuild, id: 'takeover', startDate: '2026-11-30' };
    const streak = buildRecap({
      year: '2026',
      today: '2026-12-20',
      sets: ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07'].flatMap(fullWeek),
      evidence: [],
      runs: [],
      blocks: [takeover, titanBuild],
      away: [],
    });
    expect(streak.longestStreak).toBe(4);
  });

  it('is empty for a year with nothing logged', () => {
    expect(buildRecap({ year: '2024', today: '2026-12-31', sets: [], evidence: [], runs: [], blocks: [titanBuild], away: [] })).toEqual({
      volume: 0,
      sessions: 0,
      gymVisits: 0,
      runs: 0,
      runMinutes: { long: 0, speed: 0, easy: 0, untyped: 0 },
      bestLifts: [],
      topMuscle: null,
      longestStreak: 0,
      topMonth: null,
    });
  });
});

