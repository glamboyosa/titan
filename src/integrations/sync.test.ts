import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getSyncedOn, initializeDatabase, listRuns, setRunType, tickRun } from '@/data/db';
import * as garmin from '@/integrations/garmin';
import * as gymmaster from '@/integrations/gymmaster';
import * as strava from '@/integrations/strava';
import { syncActivities, toEvidence } from '@/integrations/sync';
import type { ExternalActivity } from '@/integrations/types';

jest.mock('@/integrations/garmin', () => ({ isGarminConnected: jest.fn(), fetchSince: jest.fn() }));
jest.mock('@/integrations/strava', () => ({ isStravaConnected: jest.fn(), fetchSince: jest.fn() }));
jest.mock('@/integrations/gymmaster', () => ({ isGymMasterConnected: jest.fn(), fetchSince: jest.fn() }));

// Node's built-in SQLite, typed by hand: the app's tsconfig leaves out Node's types.
type Statement = {
  run: (...values: unknown[]) => unknown;
  all: (...values: unknown[]) => unknown[];
  get: (...values: unknown[]) => unknown;
};
type NodeDatabase = { exec: (sql: string) => void; prepare: (sql: string) => Statement };
const { DatabaseSync } = jest.requireActual<{ DatabaseSync: new (path: string) => NodeDatabase }>('node:sqlite');

/** The slice of expo-sqlite's async API the data layer uses, over a real in-memory SQLite. */
const openTestDatabase = () => {
  const sqlite = new DatabaseSync(':memory:');
  const db = {
    execAsync: async (sql: string) => sqlite.exec(sql),
    runAsync: async (sql: string, ...values: unknown[]) => sqlite.prepare(sql).run(...values),
    getAllAsync: async (sql: string, ...values: unknown[]) => sqlite.prepare(sql).all(...values),
    getFirstAsync: async (sql: string, ...values: unknown[]) => sqlite.prepare(sql).get(...values) ?? null,
    withTransactionAsync: async (task: () => Promise<void>) => {
      sqlite.exec('BEGIN');
      try {
        await task();
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return { db: db as unknown as SQLiteDatabase, sqlite };
};

const run = (externalId: string, startedAt: string, durationMin: number, distanceKm?: number): ExternalActivity => ({
  source: 'strava',
  externalId,
  startedAt,
  kind: 'run',
  durationMin,
  distanceKm,
});

const now = new Date(2026, 10, 30, 9, 0);

const connect = ({ garminOn = false, stravaOn = false, gymmasterOn = false }) => {
  jest.mocked(garmin.isGarminConnected).mockResolvedValue(garminOn);
  jest.mocked(strava.isStravaConnected).mockResolvedValue(stravaOn);
  jest.mocked(gymmaster.isGymMasterConnected).mockResolvedValue(gymmasterOn);
};

describe('toEvidence', () => {
  it('maps runs, strength and visits, and drops other activities', () => {
    expect(toEvidence(run('1', '2026-11-27T07:30:00', 40, 7), [])).toEqual({
      date: '2026-11-27',
      source: 'strava',
      kind: 'run',
      runType: 'long',
      externalId: '1',
      durationMin: 40,
      distanceKm: 7,
    });
    expect(toEvidence({ source: 'garmin', externalId: '2', startedAt: '2026-11-27T18:00:00', kind: 'strength', durationMin: 60 }, []))
      .toMatchObject({ kind: 'strength', runType: null });
    expect(toEvidence({ source: 'gymmaster', externalId: 'v', startedAt: '2026-11-27T17:55:00', kind: 'visit' }, []))
      .toMatchObject({ kind: 'visit', durationMin: null, distanceKm: null });
    expect(toEvidence({ source: 'strava', externalId: '3', startedAt: '2026-11-27T12:00:00', kind: 'walk' }, [])).toBeNull();
  });
});

describe('syncActivities', () => {
  let db: SQLiteDatabase;
  let sqlite: NodeDatabase;

  beforeEach(async () => {
    jest.resetAllMocks();
    ({ db, sqlite } = openTestDatabase());
    await initializeDatabase(db);
  });

  it('pulls only from connected sources, from four weeks back on the first sync', async () => {
    connect({ stravaOn: true });
    jest.mocked(strava.fetchSince).mockResolvedValue([run('1', '2026-11-30T07:00:00', 40, 7)]);

    expect(await syncActivities(db, now)).toEqual({ failed: [] });

    expect(garmin.fetchSince).not.toHaveBeenCalled();
    expect(gymmaster.fetchSince).not.toHaveBeenCalled();
    expect(jest.mocked(strava.fetchSince).mock.calls[0][0]).toEqual(new Date(2026, 10, 2));
    expect(await listRuns(db, '2026-11-30', '2026-12-06')).toEqual([
      { date: '2026-11-30', runType: 'long', durationMin: 40 },
    ]);
    expect(await getSyncedOn(db, 'strava')).toBe('2026-11-30');
  });

  it('restarts at the start of the week, or a day before the last sync if earlier, and updates rows it has', async () => {
    connect({ stravaOn: true });
    jest.mocked(strava.fetchSince).mockResolvedValue([run('1', '2026-11-30T07:00:00', 20)]);
    await syncActivities(db, new Date(2026, 10, 29, 9, 0));

    // Last synced Sunday: the day before is earlier than this week's Monday.
    jest.mocked(strava.fetchSince).mockResolvedValue([run('1', '2026-11-30T07:00:00', 42)]);
    await syncActivities(db, now);
    expect(jest.mocked(strava.fetchSince).mock.calls[1][0]).toEqual(new Date(2026, 10, 28));

    // Last synced Wednesday, now Thursday: a run the watch uploads late on Monday is still pulled.
    await syncActivities(db, new Date(2026, 11, 2, 9, 0));
    await syncActivities(db, new Date(2026, 11, 3, 9, 0));
    expect(jest.mocked(strava.fetchSince).mock.calls[3][0]).toEqual(new Date(2026, 10, 30));

    expect(sqlite.prepare('SELECT run_type, duration_min FROM evidence').all()).toEqual([
      { run_type: 'long', duration_min: 42 },
    ]);
  });

  it('classifies short runs against the pace history of short runs it pulls', async () => {
    connect({ stravaOn: true });
    jest.mocked(strava.fetchSince).mockResolvedValue([
      run('0', '2026-11-23T07:00:00', 45, 6.4), // a slow long run stays out of the median
      run('1', '2026-11-24T07:00:00', 20, 3.2), // 6.25 min/km
      run('2', '2026-11-25T07:00:00', 24, 4), // 6 min/km
      run('3', '2026-11-26T07:00:00', 20, 4), // 5 min/km, the fastest
    ]);
    await syncActivities(db, now);

    expect(await listRuns(db, '2026-11-24', '2026-11-26')).toEqual([
      { date: '2026-11-24', runType: 'easy', durationMin: 20 },
      { date: '2026-11-25', runType: 'easy', durationMin: 24 },
      { date: '2026-11-26', runType: 'speed', durationMin: 20 },
    ]);
  });

  it('never overwrites a run type the user picked', async () => {
    connect({ stravaOn: true });
    jest.mocked(strava.fetchSince).mockResolvedValue([run('1', '2026-11-30T07:00:00', 40, 7)]);
    await syncActivities(db, now);
    await setRunType(db, '2026-11-30', 'speed');

    await syncActivities(db, now);
    // A second source reporting the same run later still loses to the picked type.
    connect({ garminOn: true });
    jest.mocked(garmin.fetchSince).mockResolvedValue([{ ...run('g1', '2026-11-30T07:00:00', 40, 7), source: 'garmin' }]);
    await syncActivities(db, now);

    expect(await listRuns(db, '2026-11-30', '2026-11-30')).toEqual([
      { date: '2026-11-30', runType: 'speed', durationMin: 40 },
    ]);
  });

  it('keeps syncing other sources when one fails, and keeps the failed one’s sync date', async () => {
    connect({ stravaOn: true, gymmasterOn: true });
    jest.mocked(strava.fetchSince).mockRejectedValue(new Error('Strava activities request failed with 500'));
    jest.mocked(gymmaster.fetchSince).mockResolvedValue([
      { source: 'gymmaster', externalId: '2026-11-30T17:55:00.123456', startedAt: '2026-11-30T17:55:00', kind: 'visit' },
    ]);

    expect(await syncActivities(db, now)).toEqual({ failed: ['strava'] });
    expect(await getSyncedOn(db, 'strava')).toBeNull();
    expect(await getSyncedOn(db, 'gymmaster')).toBe('2026-11-30');
    expect(sqlite.prepare("SELECT kind FROM evidence WHERE source = 'gymmaster'").all()).toEqual([{ kind: 'visit' }]);
  });
});

describe('initializeDatabase', () => {
  it('upgrades a version 1 database without losing evidence', async () => {
    const { db, sqlite } = openTestDatabase();
    sqlite.exec(`
      CREATE TABLE evidence (
        id INTEGER PRIMARY KEY NOT NULL,
        date TEXT NOT NULL,
        source TEXT NOT NULL,
        kind TEXT NOT NULL,
        run_type TEXT,
        external_id TEXT,
        duration_min REAL,
        distance_km REAL,
        UNIQUE (source, external_id)
      );
      INSERT INTO evidence (date, source, kind, run_type, external_id) VALUES ('2026-11-27', 'strava', 'run', 'easy', '1');
      PRAGMA user_version = 1;
    `);

    await initializeDatabase(db);

    expect(sqlite.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2 });
    expect(sqlite.prepare('SELECT run_type, type_picked FROM evidence').all()).toEqual([
      { run_type: 'easy', type_picked: 0 },
    ]);
    expect(await getSyncedOn(db, 'strava')).toBeNull();
  });
});

describe('tickRun', () => {
  it('logs one manual run per day and changes its type on a second tick', async () => {
    const { db } = openTestDatabase();
    await initializeDatabase(db);
    await tickRun(db, '2026-11-30', 'easy');
    await tickRun(db, '2026-11-30', 'long');
    expect(await listRuns(db, '2026-11-30', '2026-11-30')).toEqual([
      { date: '2026-11-30', runType: 'long', durationMin: null },
    ]);
  });
});
