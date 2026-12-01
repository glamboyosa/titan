import { initializeDatabase, insertSet, replaceGarminSets, upsertEvidence, upsertSteps } from '@/data/db';
import { plannedSets } from '@/data/progression';
import { dayPlan } from '@/data/schedule';
import { buildSiteSummary } from '@/data/site-summary';
import { titanBuild } from '@/data/titan-build';
import type { Evidence, LocalDate } from '@/data/types';
import { openTestDatabase } from '@/integrations/test-utils';

const now = new Date('2026-12-01T09:00:00.000Z');

const evidence = (overrides: Partial<Evidence>): Evidence => ({
  date: '2026-11-30',
  source: 'strava',
  kind: 'run',
  runType: null,
  externalId: 'x',
  durationMin: 30,
  distanceKm: 5,
  ...overrides,
});

const fresh = async () => {
  const { db } = openTestDatabase();
  await initializeDatabase(db);
  return db;
};

/** Logs every planned set of the built-in block's session on `date`, at 20 kg × 10, or `limit` sets. */
const logSession = async (db: Awaited<ReturnType<typeof fresh>>, date: LocalDate, limit = Infinity) => {
  const plan = dayPlan(titanBuild, date, []);
  if (plan.kind !== 'session') throw new Error(`${date} has no session`);
  let logged = 0;
  for (const exercise of plan.session.exercises) {
    for (let setIndex = 1; setIndex <= plannedSets(exercise, plan.phase) && logged < limit; setIndex += 1) {
      await insertSet(db, { date, exercise: exercise.name, setIndex, weightKg: 20, reps: 10 });
      logged += 1;
    }
  }
  return logged;
};

describe('buildSiteSummary', () => {
  it('summarizes the last finished session with the plan’s name and the block’s volume rules', async () => {
    const db = await fresh();
    // Monday 30 Nov is Chest + Triceps in the built-in block.
    const sets = await logSession(db, '2026-11-30');

    const summary = await buildSiteSummary(db, now, 'Europe/London');

    expect(summary).toMatchObject({
      version: 1,
      generatedAt: '2026-12-01T09:00:00.000Z',
      timeZone: 'Europe/London',
      latestSession: { id: 'titan-2026-11-30', date: '2026-11-30', name: 'Chest + Triceps', sets },
    });
    // Dumbbell and one-arm work counts both sides, so the volume is above the single-side sum.
    expect(summary.latestSession!.volumeKg).toBeGreaterThan(sets * 200);
    expect(summary.latestSession?.completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(summary.days).toHaveLength(14);
    expect(summary.days.at(-1)).toEqual({ date: '2026-12-01', strength: false, run: false, walk: false, steps: null });
    expect(summary.days.at(-2)).toEqual({ date: '2026-11-30', strength: true, run: false, walk: false, steps: null });
  });

  it('keeps the last finished session while a newer one is still in progress', async () => {
    const db = await fresh();
    await logSession(db, '2026-11-27');
    // Tuesday 1 Dec, part way through Lower + Core.
    await logSession(db, '2026-12-01', 2);

    const summary = await buildSiteSummary(db, now, 'Europe/London');

    expect(summary.latestSession).toMatchObject({ date: '2026-11-27', name: 'Chest + Arms + Delts' });
    expect(summary.days.at(-1)).toEqual({ date: '2026-12-01', strength: true, run: false, walk: false, steps: null });
  });

  it('never counts a plan or a gym check-in alone as strength training', async () => {
    const db = await fresh();
    await upsertEvidence(db, evidence({ source: 'gymmaster', kind: 'visit', externalId: 'v1', durationMin: null, distanceKm: null }));

    const summary = await buildSiteSummary(db, now, 'Europe/London');

    expect(summary.latestSession).toBeNull();
    expect(summary.days.every((day) => !day.strength)).toBe(true);
  });

  it('marks watch strength days and a run reported by two sources once, without making them sessions', async () => {
    const db = await fresh();
    await upsertEvidence(db, evidence({ date: '2026-11-27', kind: 'strength', externalId: 's1', distanceKm: null }));
    await replaceGarminSets(db, '2026-11-29', [{ exercise: 'Row', setIndex: 1, weightKg: 40, reps: 10, completedAt: '2026-11-29T10:00:00Z' }]);
    await upsertEvidence(db, evidence({ date: '2026-11-28', externalId: 'r1' }));
    await upsertEvidence(db, evidence({ date: '2026-11-28', source: 'garmin', externalId: 'r1' }));

    const summary = await buildSiteSummary(db, now, 'Europe/London');

    expect(summary.days.filter((day) => day.strength).map((day) => day.date)).toEqual(['2026-11-27', '2026-11-29']);
    expect(summary.days.filter((day) => day.run).map((day) => day.date)).toEqual(['2026-11-28']);
    // Titan's completion rule counts only sets logged in Titan.
    expect(summary.latestSession).toBeNull();
  });

  it('marks walks and carries each day’s steps without counting either as training', async () => {
    const db = await fresh();
    await upsertEvidence(db, evidence({ date: '2026-11-29', kind: 'walk', externalId: 'w1' }));
    await upsertSteps(db, { date: '2026-11-29', steps: 10432, goal: 8000 });

    const day = (await buildSiteSummary(db, now, 'Europe/London')).days.find((entry) => entry.date === '2026-11-29');

    expect(day).toEqual({ date: '2026-11-29', strength: false, run: false, walk: true, steps: 10432 });
  });
});
