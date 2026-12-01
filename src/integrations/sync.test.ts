import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getSyncedOn, getSyncRun, initializeDatabase, listRuns, listStepsBetween, listWalksBetween, schemaVersion, setRunType, setSyncedOn, tickRun, upsertEvidence } from '@/data/db';
import * as garmin from '@/integrations/garmin';
import * as gymmaster from '@/integrations/gymmaster';
import * as strava from '@/integrations/strava';
import { historyStart, syncActivities, toEvidence } from '@/integrations/sync';
import { openTestDatabase, type NodeDatabase } from '@/integrations/test-utils';
import type { ExternalActivity } from '@/integrations/types';

jest.mock('@/integrations/garmin', () => ({ isGarminConnected: jest.fn(), fetchSince: jest.fn(), fetchSteps: jest.fn() }));
jest.mock('@/integrations/strava', () => ({ isStravaConnected: jest.fn(), fetchSince: jest.fn() }));
jest.mock('@/integrations/gymmaster', () => ({ isGymMasterConnected: jest.fn(), fetchSince: jest.fn() }));
jest.mock('@/integrations/sync-log', () => ({ logSync: jest.fn() }));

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
  jest.mocked(garmin.fetchSteps).mockResolvedValue([]);
};

describe('toEvidence', () => {
  it('maps runs, strength, walks and visits, and drops other activities', () => {
    expect(toEvidence(run('1', '2026-11-27T07:30:00', 40, 7), [])).toEqual({
      date: '2026-11-27',
      source: 'strava',
      kind: 'run',
      runType: 'long',
      externalId: '1',
      durationMin: 40,
      distanceKm: 7,
      steps: null,
    });
    expect(toEvidence({ source: 'garmin', externalId: '2', startedAt: '2026-11-27T18:00:00', kind: 'strength', durationMin: 60 }, []))
      .toMatchObject({ kind: 'strength', runType: null });
    expect(toEvidence({ source: 'gymmaster', externalId: 'v', startedAt: '2026-11-27T17:55:00', kind: 'visit' }, []))
      .toMatchObject({ kind: 'visit', durationMin: null, distanceKm: null });
    expect(toEvidence({ source: 'garmin', externalId: '3', startedAt: '2026-11-27T12:00:00', kind: 'walk', durationMin: 45, distanceKm: 3.8 }, []))
      .toMatchObject({ kind: 'walk', runType: null, durationMin: 45, distanceKm: 3.8 });
    expect(toEvidence({ source: 'strava', externalId: '4', startedAt: '2026-11-27T12:00:00', kind: 'ride' }, [])).toBeNull();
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

  it('pulls only from connected sources, from the start of history on the first sync', async () => {
    connect({ stravaOn: true });
    jest.mocked(strava.fetchSince).mockResolvedValue([run('1', '2026-11-30T07:00:00', 40, 7)]);

    expect(await syncActivities(db, now)).toEqual({ failed: [] });

    expect(garmin.fetchSince).not.toHaveBeenCalled();
    expect(gymmaster.fetchSince).not.toHaveBeenCalled();
    expect(jest.mocked(strava.fetchSince).mock.calls[0][0]).toEqual(historyStart);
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

  it('takes a day’s run from Strava over Garmin, and from Garmin when Strava has none', async () => {
    connect({ stravaOn: true, garminOn: true });
    jest.mocked(strava.fetchSince).mockResolvedValue([
      run('s1', '2026-11-30T07:00:00', 28), // easy by length
      run('s2', '2026-12-02T07:00:00', 0), // a recording that stopped at once
    ]);
    jest.mocked(garmin.fetchSince).mockResolvedValue([
      { ...run('g1', '2026-11-30T07:00:00', 31), source: 'garmin' }, // long by length
      { ...run('g2', '2026-12-01T07:00:00', 36), source: 'garmin' },
      { ...run('g3', '2026-12-02T07:00:00', 50), source: 'garmin' },
    ]);
    await syncActivities(db, now);

    expect(await listRuns(db, '2026-11-30', '2026-12-02')).toEqual([
      { date: '2026-11-30', runType: 'easy', durationMin: 28 },
      { date: '2026-12-01', runType: 'long', durationMin: 36 },
      { date: '2026-12-02', runType: 'long', durationMin: 50 },
    ]);
  });

  it('keeps a synced run’s length under a manual tick’s type', async () => {
    connect({ stravaOn: true });
    jest.mocked(strava.fetchSince).mockResolvedValue([run('s1', '2026-11-30T07:00:00', 40)]);
    await tickRun(db, '2026-11-30', 'speed');
    await syncActivities(db, now);

    expect(await listRuns(db, '2026-11-30', '2026-11-30')).toEqual([
      { date: '2026-11-30', runType: 'speed', durationMin: 40 },
    ]);
  });

  it('pulls a year of Garmin steps first, then from the day before the latest stored count', async () => {
    connect({ garminOn: true });
    jest.mocked(garmin.fetchSince).mockResolvedValue([]);
    jest.mocked(garmin.fetchSteps).mockResolvedValue([
      { date: '2026-11-29', steps: 9120, goal: 8000 },
      { date: '2026-11-30', steps: 1200, goal: 8000 },
    ]);
    await syncActivities(db, now);
    expect(jest.mocked(garmin.fetchSteps).mock.calls[0][0]).toEqual(new Date(2025, 10, 30));

    // Later in the day the count has grown; the row is replaced, not added.
    jest.mocked(garmin.fetchSteps).mockResolvedValue([{ date: '2026-11-30', steps: 6400, goal: 8000 }]);
    await syncActivities(db, new Date(2026, 10, 30, 18, 0));
    expect(jest.mocked(garmin.fetchSteps).mock.calls[1][0]).toEqual(new Date(2026, 10, 29));
    expect(await listStepsBetween(db, '2026-11-29', '2026-11-30')).toEqual([
      { date: '2026-11-29', steps: 9120, goal: 8000 },
      { date: '2026-11-30', steps: 6400, goal: 8000 },
    ]);
  });

  it('refetches the days missed while steps failed', async () => {
    connect({ garminOn: true });
    jest.mocked(garmin.fetchSince).mockResolvedValue([]);
    jest.mocked(garmin.fetchSteps).mockResolvedValue([{ date: '2026-11-10', steps: 7000, goal: 8000 }]);
    await syncActivities(db, new Date(2026, 10, 10, 9, 0));
    jest.mocked(garmin.fetchSteps).mockRejectedValue(new Error('Garmin steps request failed with 503'));
    await syncActivities(db, new Date(2026, 10, 20, 9, 0));

    jest.mocked(garmin.fetchSteps).mockResolvedValue([]);
    await syncActivities(db, now);
    expect(jest.mocked(garmin.fetchSteps).mock.calls[2][0]).toEqual(new Date(2026, 10, 9));
  });

  it('keeps Garmin’s activities when its steps fail', async () => {
    connect({ garminOn: true });
    jest.mocked(garmin.fetchSince).mockResolvedValue([{ ...run('g1', '2026-11-30T07:00:00', 40, 7), source: 'garmin' }]);
    jest.mocked(garmin.fetchSteps).mockRejectedValue(new Error('Garmin steps request failed with 403'));

    expect(await syncActivities(db, now)).toEqual({ failed: [] });
    expect(await listRuns(db, '2026-11-30', '2026-11-30')).toEqual([{ date: '2026-11-30', runType: 'long', durationMin: 40 }]);
    expect(await listStepsBetween(db, '2026-11-30', '2026-11-30')).toEqual([]);
  });

  it('backfills a year of steps when Garmin synced activities before steps existed', async () => {
    connect({ garminOn: true });
    await setSyncedOn(db, 'garmin', '2026-11-29');
    jest.mocked(garmin.fetchSince).mockResolvedValue([]);
    await syncActivities(db, now);
    expect(jest.mocked(garmin.fetchSteps).mock.calls[0][0]).toEqual(new Date(2025, 10, 30));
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
    expect(await getSyncRun(db, 'strava')).toEqual({
      syncedAt: null,
      imported: null,
      failedAt: now.toISOString(),
      error: 'Strava activities request failed with 500',
    });
    expect(await getSyncRun(db, 'gymmaster')).toEqual({
      syncedAt: now.toISOString(),
      imported: 1,
      failedAt: null,
      error: null,
    });
  });

  it('keeps the last good sync when a later one fails, and clears the failure on the next good one', async () => {
    connect({ gymmasterOn: true });
    const visit = { source: 'gymmaster' as const, externalId: 'v1', startedAt: '2026-11-29T17:55:00', kind: 'visit' as const };
    jest.mocked(gymmaster.fetchSince).mockResolvedValueOnce([visit]);
    await syncActivities(db, new Date(2026, 10, 29, 9, 0));
    jest.mocked(gymmaster.fetchSince).mockRejectedValueOnce(new Error('GymMaster visit request failed with 502'));
    await syncActivities(db, now);

    expect(await getSyncRun(db, 'gymmaster')).toEqual({
      syncedAt: new Date(2026, 10, 29, 9, 0).toISOString(),
      imported: 1,
      failedAt: now.toISOString(),
      error: 'GymMaster visit request failed with 502',
    });

    jest.mocked(gymmaster.fetchSince).mockResolvedValueOnce([]);
    await syncActivities(db, new Date(2026, 11, 1, 9, 0));
    expect(await getSyncRun(db, 'gymmaster')).toMatchObject({ imported: 0, failedAt: null, error: null });
  });

  it('records a failure from checking the connection too', async () => {
    connect({});
    jest.mocked(garmin.isGarminConnected).mockRejectedValue(new Error('SecureStore is unavailable'));

    expect(await syncActivities(db, now)).toEqual({ failed: ['garmin'] });
    expect(await getSyncRun(db, 'garmin')).toMatchObject({ error: 'SecureStore is unavailable' });
  });

  it('covers the same days again after a failed sync', async () => {
    connect({ stravaOn: true });
    jest.mocked(strava.fetchSince).mockResolvedValueOnce([]);
    await syncActivities(db, new Date(2026, 10, 20, 9, 0));
    jest.mocked(strava.fetchSince).mockRejectedValueOnce(new Error('Strava activities request failed with 503'));
    await syncActivities(db, now);
    jest.mocked(strava.fetchSince).mockResolvedValueOnce([]);
    await syncActivities(db, new Date(2026, 11, 1, 9, 0));

    // Both later syncs start a day before the last good one (Nov 20).
    expect(jest.mocked(strava.fetchSince).mock.calls[1][0]).toEqual(new Date(2026, 10, 19));
    expect(jest.mocked(strava.fetchSince).mock.calls[2][0]).toEqual(new Date(2026, 10, 19));
    expect(await getSyncRun(db, 'strava')).toMatchObject({ imported: 0, error: null });
  });

  it('counts only activities that became evidence as imported', async () => {
    connect({ stravaOn: true });
    jest.mocked(strava.fetchSince).mockResolvedValue([
      run('1', '2026-11-30T07:00:00', 40, 7),
      { source: 'strava', externalId: '2', startedAt: '2026-11-29T12:00:00', kind: 'ride', durationMin: 30 },
    ]);

    await syncActivities(db, now);

    expect(await getSyncRun(db, 'strava')).toMatchObject({ imported: 1, error: null });
  });
});

describe('initializeDatabase', () => {
  it('upgrades a version 1 database without losing evidence', async () => {
    const { db, sqlite } = openTestDatabase();
    sqlite.exec(`
      CREATE TABLE blocks (id TEXT PRIMARY KEY NOT NULL, definition TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0);
      CREATE UNIQUE INDEX blocks_one_active ON blocks (active) WHERE active = 1;
      CREATE TABLE away (id INTEGER PRIMARY KEY NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
      CREATE TABLE set_logs (
        id INTEGER PRIMARY KEY NOT NULL, date TEXT NOT NULL, exercise TEXT NOT NULL, set_index INTEGER NOT NULL,
        weight_kg REAL NOT NULL, reps INTEGER NOT NULL, rir INTEGER, completed_at TEXT NOT NULL, source TEXT NOT NULL
      );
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

    expect(sqlite.prepare('PRAGMA user_version').get()).toEqual({ user_version: schemaVersion });
    expect(sqlite.prepare('SELECT run_type, type_picked FROM evidence').all()).toEqual([
      { run_type: 'easy', type_picked: 0 },
    ]);
    expect(await getSyncedOn(db, 'strava')).toBeNull();
  });

  it('clears sync dates from version 3, so the next sync pulls full history', async () => {
    const { db } = openTestDatabase();
    await initializeDatabase(db);
    await setSyncedOn(db, 'gymmaster', '2026-11-29');
    await db.execAsync('DROP TABLE sync_runs; DROP TABLE daily_steps; DROP TABLE deletions; DROP TABLE site_state; DROP TABLE garmin_sent; DROP TRIGGER blocks_deleted; DROP TRIGGER away_deleted; DROP TRIGGER set_logs_deleted; DROP TRIGGER blocks_added; DROP TRIGGER away_added; DROP TRIGGER set_logs_added; PRAGMA user_version = 3;');

    await initializeDatabase(db);

    expect(await getSyncedOn(db, 'gymmaster')).toBeNull();
    expect(await getSyncRun(db, 'gymmaster')).toBeNull();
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

describe('upsertEvidence', () => {
  it('writes nothing when a sync brings back an unchanged activity, so the site isn’t asked to sync', async () => {
    const { db } = openTestDatabase();
    await initializeDatabase(db);
    const evidence = { date: '2026-11-27', source: 'strava', kind: 'run', runType: 'easy', externalId: '1', durationMin: 30, distanceKm: 5 } as const;
    await upsertEvidence(db, evidence);

    expect(await upsertEvidence(db, evidence)).toMatchObject({ changes: 0 });
    expect(await upsertEvidence(db, { ...evidence, durationMin: 31 })).toMatchObject({ changes: 1 });
    // A walk synced before Titan read steps gains them on the next sync.
    expect(await upsertEvidence(db, { ...evidence, durationMin: 31, steps: 4000 })).toMatchObject({ changes: 1 });
  });
});

describe('listWalksBetween', () => {
  it('counts a walk that Garmin and Strava both reported once, from Strava', async () => {
    const { db } = openTestDatabase();
    await initializeDatabase(db);
    const walk = { date: '2026-11-29', kind: 'walk', runType: null, durationMin: 40, distanceKm: 3.2 } as const;
    await upsertEvidence(db, { ...walk, source: 'strava', externalId: 's1' });
    await upsertEvidence(db, { ...walk, source: 'garmin', externalId: 'g1', durationMin: 41 });
    await upsertEvidence(db, { ...walk, source: 'garmin', externalId: 'g2', date: '2026-11-30', durationMin: 15, distanceKm: 1 });

    expect(await listWalksBetween(db, '2026-11-29', '2026-11-30')).toEqual([
      { date: '2026-11-29', walks: 1, minutes: 40, km: 3.2 },
      { date: '2026-11-30', walks: 1, minutes: 15, km: 1 },
    ]);
  });
});
