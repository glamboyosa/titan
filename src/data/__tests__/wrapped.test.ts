import { initializeDatabase, insertSet, upsertEvidence, upsertSteps } from '@/data/db';
import type { Evidence, LocalDate } from '@/data/types';
import { loadWrapped, toSiteWrapped } from '@/data/wrapped';
import { openTestDatabase } from '@/integrations/test-utils';

let nextId = 0;

const evidence = (overrides: Partial<Evidence>): Evidence => ({
  date: '2026-03-02',
  source: 'garmin',
  kind: 'strength',
  runType: null,
  externalId: `activity-${(nextId += 1)}`,
  durationMin: 10,
  distanceKm: null,
  ...overrides,
});

const wrappedFor = (db: Awaited<ReturnType<typeof fresh>>, today: LocalDate, year = today.slice(0, 4)) => loadWrapped(db, year, today);

const fresh = async () => {
  const { db } = openTestDatabase();
  await initializeDatabase(db);
  return db;
};

describe('buildWrapped', () => {
  it('counts a watch session reported by Garmin and Strava once, adding up its exercises', async () => {
    const db = await fresh();
    // The watch records each exercise as its own activity, and Strava copies every one.
    for (const source of ['garmin', 'strava'] as const) {
      await upsertEvidence(db, evidence({ source, durationMin: 12 }));
      await upsertEvidence(db, evidence({ source, durationMin: 8 }));
    }

    const wrapped = await wrappedFor(db, '2026-03-04');

    expect(wrapped.strength).toMatchObject({ days: 1, minutes: 20 });
    expect(wrapped.activeDays).toBe(1);
    expect(wrapped.days).toHaveLength(63);
    expect(wrapped.days.find((day) => day.date === '2026-03-02')).toEqual({ date: '2026-03-02', strength: true, run: false, walk: false });
  });

  it('adds up runs once per source, with the longest and the time by run type', async () => {
    const db = await fresh();
    await upsertEvidence(db, evidence({ date: '2026-02-01', kind: 'run', source: 'strava', runType: 'long', durationMin: 50, distanceKm: 8.4 }));
    await upsertEvidence(db, evidence({ date: '2026-02-01', kind: 'run', source: 'garmin', runType: 'long', durationMin: 50, distanceKm: 8.4 }));
    await upsertEvidence(db, evidence({ date: '2026-02-03', kind: 'run', source: 'garmin', runType: 'speed', durationMin: 20, distanceKm: 4 }));

    const { runs } = await wrappedFor(db, '2026-12-07');

    expect(runs).toMatchObject({ count: 2, km: 12.4, minutes: 70, longestKm: 8.4 });
    expect(runs.minutesByType).toEqual({ long: 50, speed: 20, easy: 0, untyped: 0 });
  });

  it('skips a run copy with no duration for the source that has the run', async () => {
    const db = await fresh();
    await upsertEvidence(db, evidence({ date: '2026-02-01', kind: 'run', source: 'strava', durationMin: null, distanceKm: null }));
    await upsertEvidence(db, evidence({ date: '2026-02-01', kind: 'run', source: 'garmin', runType: 'easy', durationMin: 45, distanceKm: 8 }));

    const { runs } = await wrappedFor(db, '2026-12-07');

    expect(runs).toMatchObject({ count: 1, km: 8, minutes: 45, longestKm: 8 });
  });

  it('finds the weeks with three strength days, the best month and the favourite weekday', async () => {
    const db = await fresh();
    // Mon 5, Tue 6 and Thu 8 Jan make one full week; Tue 13 Jan starts another.
    for (const date of ['2026-01-05', '2026-01-06', '2026-01-08', '2026-01-13', '2026-02-03']) {
      await upsertEvidence(db, evidence({ date }));
    }

    const { strength } = await wrappedFor(db, '2026-12-07');

    expect(strength).toMatchObject({ days: 5, weeksAtThree: 1, bestMonth: { month: 1, days: 4 }, favouriteWeekday: 2 });
    // Only full weeks count: 1 January 2026 is a Thursday, and the week of Monday 7 December has just begun.
    expect(strength.weeks).toBe(48);
  });

  it('counts logged sets and their volume from the first set of the year', async () => {
    const db = await fresh();
    await insertSet(db, { date: '2026-11-30', exercise: 'Leg press', setIndex: 1, weightKg: 100, reps: 10 });
    await insertSet(db, { date: '2026-12-01', exercise: 'Leg press', setIndex: 1, weightKg: 100, reps: 10 });

    const wrapped = await wrappedFor(db, '2026-12-07');

    expect(wrapped.lifting).toEqual({ sets: 2, volume: 2000, since: '2026-11-30' });
    expect(wrapped.strength.days).toBe(2);
  });

  it('lists each exercise at its heaviest weight, with the most reps at it', async () => {
    const db = await fresh();
    await insertSet(db, { date: '2026-12-01', exercise: 'Cable fly', setIndex: 1, weightKg: 60, reps: 12 });
    await insertSet(db, { date: '2026-12-02', exercise: 'Cable fly', setIndex: 1, weightKg: 65, reps: 8 });
    await insertSet(db, { date: '2026-12-02', exercise: 'Cable fly', setIndex: 2, weightKg: 65, reps: 10 });
    await insertSet(db, { date: '2026-12-03', exercise: 'Incline dumbbell press', setIndex: 1, weightKg: 30, reps: 8 });
    // A hold counts seconds, not load.
    await insertSet(db, { date: '2026-12-03', exercise: 'Side plank', setIndex: 1, weightKg: 10, reps: 45 });

    const { lifts } = await wrappedFor(db, '2026-12-07');

    expect(lifts).toEqual([
      { exercise: 'Cable fly', kg: 65, reps: 10, perHand: true },
      { exercise: 'Incline dumbbell press', kg: 30, reps: 8, perHand: true },
    ]);
  });

  it('keeps the six heaviest, and shortens long names for the website', async () => {
    const db = await fresh();
    const longName = `Test exercise ${'x'.repeat(90)}`;
    for (let index = 0; index < 7; index += 1) {
      await insertSet(db, { date: '2026-12-01', exercise: index === 0 ? longName : `Test exercise ${index}`, setIndex: 1, weightKg: 100 - index, reps: 8 });
    }

    const wrapped = await wrappedFor(db, '2026-12-07');
    const site = toSiteWrapped(wrapped, new Date('2026-12-07T12:00:00.000Z'));

    expect(wrapped.lifts.map((lift) => lift.kg)).toEqual([100, 99, 98, 97, 96, 95]);
    expect(site.lifts[0].exercise).toHaveLength(80);
  });

  it('leaves lifting out of a year with no logged sets', async () => {
    const db = await fresh();
    await upsertEvidence(db, evidence({}));

    const wrapped = await wrappedFor(db, '2026-12-07');
    expect(wrapped.lifting).toBeNull();
    expect(wrapped.lifts).toEqual([]);
  });

  it('adds up steps with the best day, and compares gym visits across years', async () => {
    const db = await fresh();
    await upsertSteps(db, { date: '2026-09-10', steps: 12449, goal: 6500 });
    await upsertSteps(db, { date: '2026-09-11', steps: 4000, goal: 6500 });
    await upsertEvidence(db, evidence({ date: '2025-06-01', kind: 'visit', source: 'gymmaster' }));
    await upsertEvidence(db, evidence({ date: '2026-06-01', kind: 'visit', source: 'gymmaster' }));
    await upsertEvidence(db, evidence({ date: '2026-06-02', kind: 'visit', source: 'gymmaster' }));

    const wrapped = await wrappedFor(db, '2026-12-07');

    expect(wrapped.steps).toEqual({ total: 16449, days: 2, best: { date: '2026-09-10', steps: 12449 } });
    expect(wrapped.visits).toEqual({ count: 2, byYear: [{ year: '2025', visits: 1 }, { year: '2026', visits: 2 }] });
  });

  it('covers a past year to 31 December, leaving later years out', async () => {
    const db = await fresh();
    await upsertEvidence(db, evidence({ date: '2025-12-31' }));
    await upsertEvidence(db, evidence({ date: '2026-01-02' }));
    await upsertEvidence(db, evidence({ date: '2025-06-01', kind: 'visit', source: 'gymmaster' }));
    await upsertEvidence(db, evidence({ date: '2026-06-01', kind: 'visit', source: 'gymmaster' }));

    const wrapped = await wrappedFor(db, '2026-12-07', '2025');

    expect(wrapped.days).toHaveLength(365);
    expect(wrapped.activeDays).toBe(1);
    expect(wrapped.visits).toEqual({ count: 1, byYear: [{ year: '2025', visits: 1 }] });
  });
});
