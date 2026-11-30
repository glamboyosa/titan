import type { SQLiteDatabase } from 'expo-sqlite';

import { titanBuild } from '@/data/titan-build';
import type { Away, Block, Evidence, LocalDate, LoggedRun, RunType } from '@/data/types';
import type { ActivitySource } from '@/integrations/types';

export const databaseName = 'titan.db';

const schemaVersion = 2;

/**
 * Runs once per launch before any screen reads the database (SQLiteProvider `onInit`).
 * Each migration and its `user_version` bump share a transaction so a failure rolls both back.
 */
export const initializeDatabase = async (db: SQLiteDatabase) => {
  await db.execAsync('PRAGMA journal_mode = WAL;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if (!row) throw new Error('Could not read the database schema version');
  if (row.user_version > schemaVersion) throw new Error('Database schema is newer than this app supports');
  if (row.user_version === schemaVersion) return;

  await db.withTransactionAsync(async () => {
    if (row.user_version < 1) {
      // Blocks keep their full definition as JSON: they are only ever read whole.
      await db.execAsync(`
        CREATE TABLE blocks (
          id TEXT PRIMARY KEY NOT NULL,
          definition TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 0
        );
        CREATE UNIQUE INDEX blocks_one_active ON blocks (active) WHERE active = 1;
        CREATE TABLE away (
          id INTEGER PRIMARY KEY NOT NULL,
          start_date TEXT NOT NULL,
          end_date TEXT NOT NULL,
          note TEXT NOT NULL DEFAULT '',
          CHECK (end_date >= start_date)
        );
        CREATE TABLE set_logs (
          id INTEGER PRIMARY KEY NOT NULL,
          date TEXT NOT NULL,
          exercise TEXT NOT NULL,
          set_index INTEGER NOT NULL,
          weight_kg REAL NOT NULL,
          reps INTEGER NOT NULL,
          rir INTEGER,
          completed_at TEXT NOT NULL,
          source TEXT NOT NULL CHECK (source IN ('titan', 'garmin'))
        );
        CREATE INDEX set_logs_exercise_date ON set_logs (exercise, date);
        CREATE TABLE evidence (
          id INTEGER PRIMARY KEY NOT NULL,
          date TEXT NOT NULL,
          source TEXT NOT NULL CHECK (source IN ('log', 'garmin', 'strava', 'gymmaster', 'manual')),
          kind TEXT NOT NULL CHECK (kind IN ('strength', 'run', 'visit')),
          run_type TEXT CHECK (run_type IN ('long', 'speed', 'easy')),
          external_id TEXT,
          duration_min REAL,
          distance_km REAL,
          UNIQUE (source, external_id)
        );
        CREATE INDEX evidence_date ON evidence (date);
      `);
      await db.runAsync(
        'INSERT INTO blocks (id, definition, active) VALUES (?, ?, 1)',
        titanBuild.id,
        JSON.stringify(titanBuild),
      );
    }
    if (row.user_version < 2) {
      // `type_picked` marks a run type the user chose, which sync never overwrites.
      await db.execAsync(`
        ALTER TABLE evidence ADD COLUMN type_picked INTEGER NOT NULL DEFAULT 0;
        CREATE TABLE sync_state (
          source TEXT PRIMARY KEY NOT NULL CHECK (source IN ('garmin', 'strava', 'gymmaster')),
          synced_on TEXT NOT NULL
        );
      `);
    }
    await db.execAsync(`PRAGMA user_version = ${schemaVersion}`);
  });
};

export const getActiveBlock = async (db: SQLiteDatabase): Promise<Block | null> => {
  const row = await db.getFirstAsync<{ definition: string }>('SELECT definition FROM blocks WHERE active = 1');
  return row ? (JSON.parse(row.definition) as Block) : null;
};

/** Saves a block as the only active one. Earlier blocks stay stored, inactive. */
export const activateBlock = (db: SQLiteDatabase, block: Block) =>
  db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE blocks SET active = 0 WHERE active = 1');
    await db.runAsync('INSERT INTO blocks (id, definition, active) VALUES (?, ?, 1)', block.id, JSON.stringify(block));
  });

export const listAway = (db: SQLiteDatabase) =>
  db.getAllAsync<Away>('SELECT id, start_date AS startDate, end_date AS endDate, note FROM away ORDER BY start_date');

export const addAway = (db: SQLiteDatabase, away: Omit<Away, 'id'>) =>
  db.runAsync('INSERT INTO away (start_date, end_date, note) VALUES (?, ?, ?)', away.startDate, away.endDate, away.note);

export const deleteAway = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM away WHERE id = ?', id);

/**
 * Runs recorded between two dates, inclusive, at most one per day: Garmin, Strava and a manual tick
 * often report the same run. A type the user picked wins over a classified one. `runType` is null
 * until classified or picked.
 */
export const listRuns = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<LoggedRun>(
    `SELECT date,
       COALESCE(MAX(CASE WHEN type_picked = 1 THEN run_type END), MAX(run_type)) AS runType,
       MAX(duration_min) AS durationMin
     FROM evidence WHERE kind = 'run' AND date BETWEEN ? AND ? GROUP BY date ORDER BY date`,
    from,
    to,
  );

export type SetLog = { id: number; exercise: string; setIndex: number; weightKg: number; reps: number };

export const listSetsOn = (db: SQLiteDatabase, date: LocalDate) =>
  db.getAllAsync<SetLog>(
    "SELECT id, exercise, set_index AS setIndex, weight_kg AS weightKg, reps FROM set_logs WHERE date = ? AND source = 'titan' ORDER BY completed_at",
    date,
  );

/** The sets of the most recent earlier session that included this exercise. */
export const lastSessionSets = async (db: SQLiteDatabase, exercise: string, before: LocalDate) => {
  const row = await db.getFirstAsync<{ date: LocalDate }>(
    // Imported Garmin sets can't tell arms apart, so only sets logged in Titan drive suggestions.
    "SELECT MAX(date) AS date FROM set_logs WHERE exercise = ? AND date < ? AND source = 'titan'",
    exercise,
    before,
  );
  if (!row?.date) return [];
  return db.getAllAsync<{ weightKg: number; reps: number }>(
    "SELECT weight_kg AS weightKg, reps FROM set_logs WHERE exercise = ? AND date = ? AND source = 'titan' ORDER BY set_index",
    exercise,
    row.date,
  );
};

export const insertSet = (db: SQLiteDatabase, set: Omit<SetLog, 'id'> & { date: LocalDate }) =>
  db.runAsync(
    "INSERT INTO set_logs (date, exercise, set_index, weight_kg, reps, completed_at, source) VALUES (?, ?, ?, ?, ?, ?, 'titan')",
    set.date,
    set.exercise,
    set.setIndex,
    set.weightKg,
    set.reps,
    new Date().toISOString(),
  );

export const deleteSet = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM set_logs WHERE id = ?', id);

/** The most recent synced runs shorter than `maxMinutes` with a distance, newest first, for pace history. */
export const listRecentShortRuns = (db: SQLiteDatabase, maxMinutes: number, limit: number) =>
  db.getAllAsync<Pick<Evidence, 'source' | 'externalId' | 'durationMin' | 'distanceKm'>>(
    `SELECT source, external_id AS externalId, duration_min AS durationMin, distance_km AS distanceKm
     FROM evidence WHERE kind = 'run' AND duration_min > 0 AND duration_min < ? AND distance_km > 0
     ORDER BY date DESC LIMIT ?`,
    maxMinutes,
    limit,
  );

/**
 * Inserts synced evidence, or refreshes a row already synced under the same source and id. A run
 * type the user picked is kept.
 */
export const upsertEvidence = (db: SQLiteDatabase, evidence: Evidence) =>
  db.runAsync(
    `INSERT INTO evidence (date, source, kind, run_type, external_id, duration_min, distance_km)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source, external_id) DO UPDATE SET
       date = excluded.date,
       kind = excluded.kind,
       run_type = CASE WHEN type_picked = 1 THEN run_type ELSE excluded.run_type END,
       duration_min = excluded.duration_min,
       distance_km = excluded.distance_km`,
    evidence.date,
    evidence.source,
    evidence.kind,
    evidence.runType,
    evidence.externalId,
    evidence.durationMin,
    evidence.distanceKm,
  );

/** The "Ran today?" tick: one manual run per day, keyed by its date, with the type the user chose. */
export const tickRun = (db: SQLiteDatabase, date: LocalDate, runType: RunType) =>
  db.runAsync(
    `INSERT INTO evidence (date, source, kind, run_type, external_id, type_picked)
     VALUES (?, 'manual', 'run', ?, ?, 1)
     ON CONFLICT (source, external_id) DO UPDATE SET run_type = excluded.run_type, type_picked = 1`,
    date,
    runType,
    date,
  );

/** Sets the type of a day's run on every source that reported it, and pins it against sync. */
export const setRunType = (db: SQLiteDatabase, date: LocalDate, runType: RunType) =>
  db.runAsync("UPDATE evidence SET run_type = ?, type_picked = 1 WHERE kind = 'run' AND date = ?", runType, date);

export const getSyncedOn = async (db: SQLiteDatabase, source: ActivitySource) => {
  const row = await db.getFirstAsync<{ syncedOn: LocalDate }>(
    'SELECT synced_on AS syncedOn FROM sync_state WHERE source = ?',
    source,
  );
  return row?.syncedOn ?? null;
};

export const setSyncedOn = (db: SQLiteDatabase, source: ActivitySource, date: LocalDate) =>
  db.runAsync(
    'INSERT INTO sync_state (source, synced_on) VALUES (?, ?) ON CONFLICT (source) DO UPDATE SET synced_on = excluded.synced_on',
    source,
    date,
  );
