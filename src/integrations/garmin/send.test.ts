import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Decoder, Stream } from '@garmin/fitsdk';

import { initializeDatabase, insertSet, upsertEvidence } from '@/data/db';
import { uploadActivityFile } from '@/integrations/garmin';
import { sendSessionsToGarmin } from '@/integrations/garmin/send';
import { openTestDatabase } from '@/integrations/test-utils';
import { toLocalDateString } from '@/integrations/types';

jest.mock('@/integrations/garmin', () => ({ uploadActivityFile: jest.fn() }));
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
