import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Decoder, Stream } from '@garmin/fitsdk';

import { initializeDatabase, insertSet, listStepsBetween, listWalksBetween, logWalk, saveMovesWithSets, upsertEvidence, upsertSteps } from '@/data/db';
import { titanBuild } from '@/data/titan-build';
import { fetchWeightKg, uploadActivityFile } from '@/integrations/garmin';
import { sendSessionsToGarmin, sendWalksToGarmin } from '@/integrations/garmin/send';
import { openTestDatabase } from '@/integrations/test-utils';
import { toLocalDateString } from '@/integrations/types';

jest.mock('@/integrations/garmin', () => ({ uploadActivityFile: jest.fn(), fetchWeightKg: jest.fn() }));
jest.mock('@/integrations/sync-log', () => ({ logSync: jest.fn() }));

const logSet = (db: SQLiteDatabase, date: string, exercise: string) =>
  insertSet(db, { date, exercise, setIndex: 1, weightKg: 40, reps: 10 });

const uploadedSets = (call: number) => {
  const bytes = jest.mocked(uploadActivityFile).mock.calls[call][0];
  const { messages } = new Decoder(Stream.fromByteArray(bytes)).read();
  return (messages as unknown as { setMesgs: { setType: string; repetitions?: number }[] }).setMesgs.filter((set) => set.setType === 'active');
};

const sessionStart = (call: number) => {
  const bytes = jest.mocked(uploadActivityFile).mock.calls[call][0];
  const { messages } = new Decoder(Stream.fromByteArray(bytes)).read();
  return (messages as unknown as { sessionMesgs: { startTime: Date }[] }).sessionMesgs[0].startTime;
};

// A Saturday after every test day.
const later = new Date(2026, 11, 5, 20, 0);

describe('sendSessionsToGarmin', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    jest.resetAllMocks();
    ({ db } = openTestDatabase());
    await initializeDatabase(db);
  });

  it('never sends a session again after it moves to another day', async () => {
    await logSet(db, '2026-11-30', 'Cable fly');
    await sendSessionsToGarmin(db, later);
    await saveMovesWithSets(db, titanBuild, [{ from: '2026-11-30', to: '2026-12-01' }], '2026-11-30', '2026-12-01');

    expect(await sendSessionsToGarmin(db, later)).toEqual([]);
  });

  it('sends only the Titan sessions Garmin has no strength activity for, once', async () => {
    await logSet(db, '2026-11-30', 'Lat pulldown');
    await logSet(db, '2026-12-01', 'Leg press');
    await logSet(db, '2026-12-01', 'Calf raise');
    // The watch recorded the 30th.
    await upsertEvidence(db, {
      date: '2026-11-30',
      source: 'garmin',
      kind: 'strength',
      runType: null,
      externalId: '1',
      durationMin: 40,
      distanceKm: null,
    });

    expect(await sendSessionsToGarmin(db, later)).toEqual(['2026-12-01']);
    expect(uploadActivityFile).toHaveBeenCalledTimes(1);
    expect(uploadedSets(0)).toHaveLength(2);

    // Garmin's copy may never come back in a sync, so a sent day is never sent again.
    expect(await sendSessionsToGarmin(db, later)).toEqual([]);
    expect(uploadActivityFile).toHaveBeenCalledTimes(1);
  });

  it('puts a session logged on a later day on its own day', async () => {
    // insertSet stamps sets with the current time, whatever day they are logged for.
    await logSet(db, '2026-11-02', 'Leg press');
    await sendSessionsToGarmin(db, later);
    expect(toLocalDateString(sessionStart(0))).toBe('2026-11-02');
  });

  it('keeps a session that ran past midnight in order on its own day', async () => {
    await logSet(db, '2026-11-02', 'Leg press');
    await logSet(db, '2026-11-02', 'Calf raise');
    await db.runAsync("UPDATE set_logs SET completed_at = ? WHERE exercise = 'Leg press'", new Date(2026, 10, 2, 23, 50).toISOString());
    await db.runAsync("UPDATE set_logs SET completed_at = ? WHERE exercise = 'Calf raise'", new Date(2026, 10, 3, 0, 10).toISOString());
    await sendSessionsToGarmin(db, later);
    expect(sessionStart(0)).toEqual(new Date(2026, 10, 2, 23, 49, 15));
    expect(uploadedSets(0)).toHaveLength(2);
  });

  it('holds today’s session until every planned set is logged', async () => {
    // 1 December is a Lower + Core day in the seed block.
    await logSet(db, '2026-12-01', 'Leg press');
    expect(await sendSessionsToGarmin(db, new Date(2026, 11, 1, 15, 0))).toEqual([]);
    expect(uploadActivityFile).not.toHaveBeenCalled();
    expect(await sendSessionsToGarmin(db, new Date(2026, 11, 2, 9, 0))).toEqual(['2026-12-01']);
  });

  it('does not mark a day sent when the upload fails', async () => {
    await logSet(db, '2026-12-01', 'Leg press');
    jest.mocked(uploadActivityFile).mockRejectedValueOnce(new Error('Garmin upload failed with 500'));
    await expect(sendSessionsToGarmin(db, later)).rejects.toThrow('500');
    expect(await sendSessionsToGarmin(db, later)).toEqual(['2026-12-01']);
  });

  it('sends a plank from the split as a hold', async () => {
    await logSet(db, '2026-12-03', 'Side plank');
    await sendSessionsToGarmin(db, later);
    expect(uploadedSets(0)[0].repetitions).toBeUndefined();
  });
});

const uploadedWalk = () => {
  const bytes = jest.mocked(uploadActivityFile).mock.calls[0][0];
  const { messages } = new Decoder(Stream.fromByteArray(bytes)).read();
  return (messages as unknown as { sessionMesgs: Record<string, unknown>[] }).sessionMesgs[0];
};

describe('sendWalksToGarmin', () => {
  let db: SQLiteDatabase;
  const walk = { date: '2026-12-01', startedAt: '2026-12-01T14:49:00.000Z', minutes: 60, km: 4.828, steps: 6000 };

  beforeEach(async () => {
    jest.resetAllMocks();
    ({ db } = openTestDatabase());
    await initializeDatabase(db);
  });

  it('sends a logged walk with its steps and calories from the Garmin weight, once', async () => {
    jest.mocked(fetchWeightKg).mockResolvedValue(119);
    await logWalk(db, walk);
    expect(await sendWalksToGarmin(db)).toBe(1);
    expect(uploadedWalk()).toMatchObject({ sport: 'walking', totalDistance: 4828, totalCycles: 3000, totalStrides: 3000, totalCalories: 417, totalTimerTime: 3600 });
    expect(await sendWalksToGarmin(db)).toBe(0);
    expect(uploadActivityFile).toHaveBeenCalledTimes(1);
  });

  it('keeps a walk unsent when its upload fails, and sends it next time', async () => {
    jest.mocked(fetchWeightKg).mockResolvedValue(119);
    jest.mocked(uploadActivityFile).mockRejectedValueOnce(new Error('Garmin upload failed with 500'));
    await logWalk(db, walk);
    await expect(sendWalksToGarmin(db)).rejects.toThrow('500');
    expect(await sendWalksToGarmin(db)).toBe(1);
    expect(await sendWalksToGarmin(db)).toBe(0);
  });

  it('uploads a walk once when two sends overlap', async () => {
    jest.mocked(fetchWeightKg).mockResolvedValue(119);
    await logWalk(db, walk);
    const counts = await Promise.all([sendWalksToGarmin(db), sendWalksToGarmin(db)]);
    expect(counts).toEqual([1, 0]);
    expect(uploadActivityFile).toHaveBeenCalledTimes(1);
  });

  it('counts a logged walk once, on top of the watch’s walks, before and after its copies come back', async () => {
    const synced = { date: '2026-12-01', kind: 'walk' as const, runType: null, durationMin: 30, distanceKm: 2.5 };
    const both = [{ date: '2026-12-01', walks: 2, minutes: 90, km: 2.5 + 4.828 }];
    await upsertEvidence(db, { ...synced, source: 'strava', externalId: 's1' });
    await upsertEvidence(db, { ...synced, source: 'garmin', externalId: 'g1' });
    await logWalk(db, walk);
    expect(await listWalksBetween(db, '2026-12-01', '2026-12-01')).toEqual(both);

    // Sent, but Garmin's copy hasn't come back yet.
    jest.mocked(fetchWeightKg).mockResolvedValue(119);
    await sendWalksToGarmin(db);
    expect(await listWalksBetween(db, '2026-12-01', '2026-12-01')).toEqual(both);

    // Garmin's copy, and Strava's from Garmin forwarding it.
    const copy = { ...synced, durationMin: 60, distanceKm: 4.83 };
    await upsertEvidence(db, { ...copy, source: 'garmin', externalId: 'g2' });
    await upsertEvidence(db, { ...copy, source: 'strava', externalId: 's2' });
    expect(await listWalksBetween(db, '2026-12-01', '2026-12-01')).toEqual(both);
  });

  it('sends no calories when the Garmin profile has no weight', async () => {
    jest.mocked(fetchWeightKg).mockResolvedValue(null);
    await logWalk(db, walk);
    await sendWalksToGarmin(db);
    expect(uploadedWalk().totalCalories).toBeUndefined();
  });

  it('adds a logged walk’s steps to Garmin’s count for the day', async () => {
    await upsertSteps(db, { date: '2026-12-01', steps: 4000, goal: 8000 });
    await logWalk(db, walk);
    await logWalk(db, { ...walk, date: '2026-12-02', startedAt: '2026-12-02T10:00:00.000Z', steps: 2000 });
    expect(await listStepsBetween(db, '2026-12-01', '2026-12-02')).toEqual([
      { date: '2026-12-01', steps: 10000, goal: 8000 },
      { date: '2026-12-02', steps: 2000, goal: null },
    ]);
  });

  it('adds the steps of a walk Garmin has that no watch recorded, and of a sent walk only once', async () => {
    await upsertSteps(db, { date: '2026-12-01', steps: 3873, goal: 8620 });
    // A walk uploaded straight to Garmin Connect: Garmin's day total leaves it out.
    const uploaded = { date: '2026-12-01', kind: 'walk' as const, runType: null, durationMin: 60, distanceKm: 4.83, steps: 6000 };
    await upsertEvidence(db, { ...uploaded, source: 'garmin', externalId: 'g-upload' });
    expect(await listStepsBetween(db, '2026-12-01', '2026-12-01')).toEqual([{ date: '2026-12-01', steps: 9873, goal: 8620 }]);

    // A walk logged in Titan and sent: Garmin's copy of it comes back with the same steps.
    jest.mocked(fetchWeightKg).mockResolvedValue(119);
    await logWalk(db, { ...walk, date: '2026-12-02', startedAt: '2026-12-02T10:00:00.000Z', minutes: 30, steps: 3000 });
    await sendWalksToGarmin(db);
    await upsertEvidence(db, { ...uploaded, date: '2026-12-02', durationMin: 30, steps: 3000, source: 'garmin', externalId: 'g-copy' });
    expect(await listStepsBetween(db, '2026-12-02', '2026-12-02')).toEqual([{ date: '2026-12-02', steps: 3000, goal: null }]);
  });

  it('doesn’t count Garmin’s copy of a logged walk while this phone still thinks it unsent', async () => {
    // The other phone sent it; this one has the logged walk but not yet the news.
    await logWalk(db, { ...walk, minutes: 30, steps: 3000 });
    await upsertEvidence(db, { date: '2026-12-01', kind: 'walk', runType: null, durationMin: 30, distanceKm: 2.4, steps: 3000, source: 'garmin', externalId: 'g-copy' });
    expect(await listStepsBetween(db, '2026-12-01', '2026-12-01')).toEqual([{ date: '2026-12-01', steps: 3000, goal: null }]);
  });
});
