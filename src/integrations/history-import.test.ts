import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SQLiteDatabase } from 'expo-sqlite';

import { initializeDatabase, insertSet, listEvidenceBetween, listSetsBetween } from '@/data/db';
import * as garmin from '@/integrations/garmin';
import fixture from '@/integrations/garmin/__fixtures__/exercise-sets.json';
import { importGarminStrength } from '@/integrations/history-import';
import { openTestDatabase } from '@/integrations/test-utils';

jest.mock('@/integrations/garmin', () => ({ fetchSince: jest.fn(), fetchExerciseSets: jest.fn() }));

const strength = (externalId: string, startedAt: string) => ({ source: 'garmin' as const, externalId, startedAt, kind: 'strength' as const, durationMin: 50 });

describe('importGarminStrength', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    jest.resetAllMocks();
    ({ db } = openTestDatabase());
    await initializeDatabase(db);
    jest.mocked(garmin.fetchExerciseSets).mockResolvedValue(fixture);
  });

  it('imports strength sets as Garmin sets with evidence, and replaces them on a second run', async () => {
    jest.mocked(garmin.fetchSince).mockResolvedValue([
      strength('1001', '2025-03-03T18:00:00'),
      { source: 'garmin', externalId: '1002', startedAt: '2025-03-04T07:00:00', kind: 'run', durationMin: 30 },
    ]);

    expect(await importGarminStrength(db)).toEqual({ days: 1, sets: 3 });
    expect(await importGarminStrength(db)).toEqual({ days: 1, sets: 3 });

    expect(garmin.fetchExerciseSets).not.toHaveBeenCalledWith('1002');
    expect(await listSetsBetween(db, '2025-03-03', '2025-03-03')).toEqual([
      { date: '2025-03-03', exercise: 'Incline dumbbell press', weightKg: 22, reps: 8, source: 'garmin', completedAt: '2025-03-03T18:02:10.000Z' },
      { date: '2025-03-03', exercise: 'Calf raise', weightKg: 61.24, reps: 15, source: 'garmin', completedAt: '2025-03-03T18:05:00.000Z' },
      { date: '2025-03-03', exercise: 'Weighted pull up', weightKg: 0, reps: 6, source: 'garmin', completedAt: '2025-03-03T18:08:00.000Z' },
    ]);
    expect(await listEvidenceBetween(db, '2025-03-01', '2025-03-31')).toEqual([{ date: '2025-03-03', source: 'garmin', kind: 'strength' }]);
  });

  it('leaves a day logged in Titan alone', async () => {
    await insertSet(db, { date: '2025-03-03', exercise: 'Leg press', setIndex: 1, weightKg: 100, reps: 10 });
    jest.mocked(garmin.fetchSince).mockResolvedValue([strength('1001', '2025-03-03T18:00:00')]);

    expect(await importGarminStrength(db)).toEqual({ days: 0, sets: 0 });
    expect((await listSetsBetween(db, '2025-03-03', '2025-03-03')).map((set) => set.source)).toEqual(['titan']);
  });

  it('drops earlier Garmin sets once the day is logged in Titan', async () => {
    jest.mocked(garmin.fetchSince).mockResolvedValue([strength('1001', '2025-03-03T18:00:00')]);
    await importGarminStrength(db);
    await insertSet(db, { date: '2025-03-03', exercise: 'Leg press', setIndex: 1, weightKg: 100, reps: 10 });

    expect(await importGarminStrength(db)).toEqual({ days: 0, sets: 0 });
    expect((await listSetsBetween(db, '2025-03-03', '2025-03-03')).map((set) => set.source)).toEqual(['titan']);
  });

  it('reports progress through the strength activities', async () => {
    jest.mocked(garmin.fetchSince).mockResolvedValue([
      strength('1001', '2025-03-03T18:00:00'),
      strength('1003', '2025-03-05T18:00:00'),
    ]);
    const progress: [number, number][] = [];

    await importGarminStrength(db, (done, total) => progress.push([done, total]));

    expect(progress).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
  });
});
