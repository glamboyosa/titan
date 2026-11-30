import type { SQLiteDatabase } from 'expo-sqlite';

import { titanBuild } from '@/data/titan-build';
import type { Away, Block, LocalDate, RunType } from '@/data/types';

export const databaseName = 'titan.db';

const schemaVersion = 1;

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
    await db.execAsync(`PRAGMA user_version = ${schemaVersion}`);
  });
};

export const getActiveBlock = async (db: SQLiteDatabase): Promise<Block | null> => {
  const row = await db.getFirstAsync<{ definition: string }>('SELECT definition FROM blocks WHERE active = 1');
  return row ? (JSON.parse(row.definition) as Block) : null;
};

export const listAway = (db: SQLiteDatabase) =>
  db.getAllAsync<Away>('SELECT id, start_date AS startDate, end_date AS endDate, note FROM away ORDER BY start_date');

export const addAway = (db: SQLiteDatabase, away: Omit<Away, 'id'>) =>
  db.runAsync('INSERT INTO away (start_date, end_date, note) VALUES (?, ?, ?)', away.startDate, away.endDate, away.note);

export const deleteAway = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM away WHERE id = ?', id);

/**
 * Runs recorded between two dates, inclusive, at most one per day: Garmin, Strava and a manual tick
 * often report the same run. `runType` is null until classified or picked by the user.
 */
export const listRuns = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<{ date: LocalDate; runType: RunType | null }>(
    "SELECT date, MAX(run_type) AS runType FROM evidence WHERE kind = 'run' AND date BETWEEN ? AND ? GROUP BY date ORDER BY date",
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
