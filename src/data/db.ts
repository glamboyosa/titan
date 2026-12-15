import type { SQLiteDatabase } from 'expo-sqlite';

import { titanBuild } from '@/data/titan-build';
import type { Away, Block, DailySteps, DayActivityTotal, DayWalks, Evidence, EvidenceKind, LocalDate, LoggedRun, RunType, SessionMove } from '@/data/types';
import type { EarlierBest, SetTotal } from '@/data/periods';
import type { RecapEvidence, SetSource, VolumeSet } from '@/data/volume';
import type { ActivitySource } from '@/integrations/types';

export const databaseName = 'titan.db';

export const schemaVersion = 10;

/**
 * Runs once per launch before any screen reads the database (SQLiteProvider `onInit`).
 * Each migration and its `user_version` bump share a transaction so a failure rolls both back.
 */
export const initializeDatabase = async (db: SQLiteDatabase) => {
  // The site sync merges on a second connection. A set logged meanwhile waits for it instead of
  // failing with "database is locked".
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');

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
    if (row.user_version < 3) {
      // Blocks now take over by date, so several can be scheduled at once and none is flagged active.
      await db.execAsync(`
        DROP INDEX blocks_one_active;
        ALTER TABLE blocks DROP COLUMN active;
      `);
    }
    if (row.user_version < 4) {
      // `sync_runs` keeps each source's last good sync and last failure for Settings. Clearing
      // `sync_state` makes the next sync pull full history: first syncs used to reach back 28 days.
      await db.execAsync(`
        CREATE TABLE sync_runs (
          source TEXT PRIMARY KEY NOT NULL CHECK (source IN ('garmin', 'strava', 'gymmaster')),
          synced_at TEXT,
          imported INTEGER,
          failed_at TEXT,
          error TEXT
        );
        DELETE FROM sync_state;
      `);
    }
    if (row.user_version < 5) {
      // One row per day from Garmin's daily summary. Steps aren't training evidence, so they sit apart.
      await db.execAsync(`
        CREATE TABLE daily_steps (
          date TEXT PRIMARY KEY NOT NULL,
          steps INTEGER NOT NULL,
          goal INTEGER
        );
      `);
    }
    if (row.user_version < 6) {
      // Phones share their history through the website. A deleted row leaves a marker, keyed like
      // the backup merge matches rows, so the delete reaches the other phone instead of the row
      // coming back from it. Watch sets are left out: each phone rebuilds them from Garmin.
      // `site_state` keeps the last summary the website accepted, so a failed upload is retried.
      await db.execAsync(`
        CREATE TABLE deletions (
          table_name TEXT NOT NULL,
          entry_key TEXT NOT NULL,
          deleted_at TEXT NOT NULL,
          PRIMARY KEY (table_name, entry_key)
        );
        CREATE TRIGGER blocks_deleted AFTER DELETE ON blocks BEGIN
          INSERT OR IGNORE INTO deletions VALUES ('blocks', json_array(OLD.id), strftime('%Y-%m-%dT%H:%M:%fZ'));
        END;
        CREATE TRIGGER away_deleted AFTER DELETE ON away BEGIN
          INSERT OR IGNORE INTO deletions
          VALUES ('away', json_array(OLD.start_date, OLD.end_date, OLD.note), strftime('%Y-%m-%dT%H:%M:%fZ'));
        END;
        CREATE TRIGGER set_logs_deleted AFTER DELETE ON set_logs WHEN OLD.source = 'titan' BEGIN
          INSERT OR IGNORE INTO deletions
          VALUES ('set_logs', json_array(OLD.date, OLD.exercise, OLD.set_index, OLD.completed_at), strftime('%Y-%m-%dT%H:%M:%fZ'));
        END;
        CREATE TABLE site_state (
          id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
          published_summary TEXT
        );
      `);
    }
    if (row.user_version < 7) {
      // Adding an entry back clears its deletion marker, so the next merge doesn't delete it again.
      // `synced_backup` is the history as the phones last agreed on it: the base that tells an edit
      // made here from one made on the other phone.
      await db.execAsync(`
        CREATE TRIGGER blocks_added AFTER INSERT ON blocks BEGIN
          DELETE FROM deletions WHERE table_name = 'blocks' AND entry_key = json_array(NEW.id);
        END;
        CREATE TRIGGER away_added AFTER INSERT ON away BEGIN
          DELETE FROM deletions WHERE table_name = 'away' AND entry_key = json_array(NEW.start_date, NEW.end_date, NEW.note);
        END;
        CREATE TRIGGER set_logs_added AFTER INSERT ON set_logs WHEN NEW.source = 'titan' BEGIN
          DELETE FROM deletions
          WHERE table_name = 'set_logs' AND entry_key = json_array(NEW.date, NEW.exercise, NEW.set_index, NEW.completed_at);
        END;
        ALTER TABLE site_state ADD COLUMN synced_backup TEXT;
      `);
    }
    if (row.user_version < 8) {
      // Walks become evidence. SQLite can't change a CHECK, so the table is rebuilt. Clearing
      // `sync_state` makes the next sync pull full history again, so past walks come in too.
      await db.execAsync(`
        CREATE TABLE evidence_next (
          id INTEGER PRIMARY KEY NOT NULL,
          date TEXT NOT NULL,
          source TEXT NOT NULL CHECK (source IN ('log', 'garmin', 'strava', 'gymmaster', 'manual')),
          kind TEXT NOT NULL CHECK (kind IN ('strength', 'run', 'walk', 'visit')),
          run_type TEXT CHECK (run_type IN ('long', 'speed', 'easy')),
          external_id TEXT,
          duration_min REAL,
          distance_km REAL,
          type_picked INTEGER NOT NULL DEFAULT 0,
          UNIQUE (source, external_id)
        );
        INSERT INTO evidence_next (id, date, source, kind, run_type, external_id, duration_min, distance_km, type_picked)
          SELECT id, date, source, kind, run_type, external_id, duration_min, distance_km, type_picked FROM evidence;
        DROP TABLE evidence;
        ALTER TABLE evidence_next RENAME TO evidence;
        CREATE INDEX evidence_date ON evidence (date);
        DELETE FROM sync_state;
      `);
    }
    if (row.user_version < 9) {
      // Days whose session this phone sent to Garmin Connect. Garmin's copy may fall outside the
      // days later syncs pull, so this keeps it from being sent again.
      await db.execAsync('CREATE TABLE garmin_sent (date TEXT PRIMARY KEY NOT NULL);');
    }
    if (row.user_version < 10) {
      // Walks logged by hand carry their estimated steps, and whether Garmin Connect has them yet.
      await db.execAsync(`
        ALTER TABLE evidence ADD COLUMN steps INTEGER;
        ALTER TABLE evidence ADD COLUMN garmin_sent INTEGER NOT NULL DEFAULT 0;
      `);
    }
    await db.execAsync(`PRAGMA user_version = ${schemaVersion}`);
  });
};

/** Every block, the most recently accepted first, so its exercises win in the volume catalog. */
export const listBlocks = async (db: SQLiteDatabase) =>
  (await db.getAllAsync<{ definition: string }>('SELECT definition FROM blocks ORDER BY rowid DESC')).map(
    (row) => JSON.parse(row.definition) as Block,
  );

/** Schedules a block. It takes over on its start date; see `blockOn`. */
export const addBlock = (db: SQLiteDatabase, block: Block) =>
  db.runAsync('INSERT INTO blocks (id, definition) VALUES (?, ?)', block.id, JSON.stringify(block));

/** Saves a block's shifted sessions. */
export const saveMoves = (db: SQLiteDatabase, block: Block, moves: SessionMove[]) =>
  db.runAsync('UPDATE blocks SET definition = ? WHERE id = ?', JSON.stringify({ ...block, moves }), block.id);

/**
 * Moves the sets logged in Titan on one day to another and saves the block's shifted sessions.
 * Re-inserted rather than updated, so the old rows leave deletion markers for the other phone. A
 * session already sent to Garmin stays sent under its new day.
 */
export const saveMovesWithSets = (db: SQLiteDatabase, block: Block, moves: SessionMove[], from: LocalDate, to: LocalDate) =>
  db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO set_logs (date, exercise, set_index, weight_kg, reps, rir, completed_at, source)
         SELECT ?, exercise, set_index, weight_kg, reps, rir, completed_at, source FROM set_logs
         WHERE source = 'titan' AND date = ? ORDER BY id`,
      to,
      from,
    );
    await db.runAsync("DELETE FROM set_logs WHERE source = 'titan' AND date = ?", from);
    await db.runAsync('INSERT OR IGNORE INTO garmin_sent (date) SELECT ? FROM garmin_sent WHERE date = ?', to, from);
    await saveMoves(db, block, moves);
  });

export const deleteBlock = (db: SQLiteDatabase, id: string) => db.runAsync('DELETE FROM blocks WHERE id = ?', id);

export const listAway = (db: SQLiteDatabase) =>
  db.getAllAsync<Away>('SELECT id, start_date AS startDate, end_date AS endDate, note FROM away ORDER BY start_date');

export const addAway = (db: SQLiteDatabase, away: Omit<Away, 'id'>) =>
  db.runAsync('INSERT INTO away (start_date, end_date, note) VALUES (?, ?, ?)', away.startDate, away.endDate, away.note);

export const deleteAway = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM away WHERE id = ?', id);

/**
 * Runs between two dates, inclusive, one per day. When several sources report it, Strava's copy
 * wins, then Garmin's, then a manual tick, so a day's length and guessed type come from one
 * recording. A copy with no length (a recording that stopped at once) loses to any copy with one.
 * A type the user picked wins over any guess; `runType` is null until classified or picked.
 */
export const listRuns = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<LoggedRun>(
    `WITH ranked AS (
       SELECT date, run_type, duration_min,
         MAX(CASE WHEN type_picked = 1 THEN run_type END) OVER (PARTITION BY date) AS picked,
         ROW_NUMBER() OVER (
           PARTITION BY date
           ORDER BY COALESCE(duration_min, 0) = 0 AND source != 'manual',
             CASE source WHEN 'strava' THEN 0 WHEN 'garmin' THEN 1 ELSE 2 END, duration_min DESC
         ) AS rank
       FROM evidence WHERE kind = 'run' AND date BETWEEN ? AND ?
     )
     SELECT date, COALESCE(picked, run_type) AS runType, duration_min AS durationMin
     FROM ranked WHERE rank = 1 ORDER BY date`,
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

export type SetRecord = VolumeSet & { completedAt: string };

/** Sets from both sources between two dates, inclusive, in the order they were done. */
export const listSetsBetween = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<SetRecord>(
    `SELECT date, exercise, weight_kg AS weightKg, reps, source, completed_at AS completedAt
     FROM set_logs WHERE date BETWEEN ? AND ? ORDER BY completed_at`,
    from,
    to,
  );

/** Earlier Titan sets of these exercises: the history a session's PRs are measured against. */
export const listTitanSetsBefore = async (db: SQLiteDatabase, before: LocalDate, exercises: string[]) => {
  if (exercises.length === 0) return [];
  return db.getAllAsync<VolumeSet>(
    `SELECT date, exercise, weight_kg AS weightKg, reps, source FROM set_logs
     WHERE source = 'titan' AND date < ? AND exercise IN (${exercises.map(() => '?').join(', ')})`,
    before,
    ...exercises,
  );
};

/** Dates with sets logged in Titan before `before`, newest first. */
export const listTitanDatesBefore = async (db: SQLiteDatabase, before: LocalDate) =>
  (
    await db.getAllAsync<{ date: LocalDate }>(
      "SELECT DISTINCT date FROM set_logs WHERE source = 'titan' AND date < ? ORDER BY date DESC",
      before,
    )
  ).map((row) => row.date);

/**
 * Replaces one day's imported Garmin sets, so a second import never doubles them. A day already
 * logged in Titan keeps only its Titan sets, even when it was logged after an earlier import: the watch
 * would have recorded the same session.
 * Returns how many sets went in.
 */
export const replaceGarminSets = async (
  db: SQLiteDatabase,
  date: LocalDate,
  sets: (Omit<SetLog, 'id'> & { completedAt: string })[],
) => {
  await db.runAsync("DELETE FROM set_logs WHERE source = 'garmin' AND date = ?", date);
  const titan = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM set_logs WHERE source = 'titan' AND date = ?",
    date,
  );
  if (titan && titan.count > 0) return 0;
  for (const set of sets) {
    await db.runAsync(
      "INSERT INTO set_logs (date, exercise, set_index, weight_kg, reps, completed_at, source) VALUES (?, ?, ?, ?, ?, ?, 'garmin')",
      date,
      set.exercise,
      set.setIndex,
      set.weightKg,
      set.reps,
      set.completedAt,
    );
  }
  return sets.length;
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
    `INSERT INTO evidence (date, source, kind, run_type, external_id, duration_min, distance_km, steps)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source, external_id) DO UPDATE SET
       date = excluded.date,
       kind = excluded.kind,
       run_type = CASE WHEN type_picked = 1 THEN run_type ELSE excluded.run_type END,
       duration_min = excluded.duration_min,
       distance_km = excluded.distance_km,
       steps = excluded.steps
     -- An unchanged activity isn't written, so a sync that finds nothing new changes nothing.
     WHERE date IS NOT excluded.date OR kind IS NOT excluded.kind
       OR (type_picked = 0 AND run_type IS NOT excluded.run_type)
       OR duration_min IS NOT excluded.duration_min OR distance_km IS NOT excluded.distance_km
       OR steps IS NOT excluded.steps`,
    evidence.date,
    evidence.source,
    evidence.kind,
    evidence.runType,
    evidence.externalId,
    evidence.durationMin,
    evidence.distanceKm,
    evidence.steps ?? null,
  );

/** Logged sets per day, for attendance. Counting in SQL keeps a whole block's history cheap to load. */
export const listSetCountsBetween = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<{ date: LocalDate; count: number }>(
    'SELECT date, COUNT(*) AS count FROM set_logs WHERE date BETWEEN ? AND ? GROUP BY date',
    from,
    to,
  );

export const listEvidenceKindsBetween = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<{ date: LocalDate; kind: EvidenceKind }>(
    'SELECT DISTINCT date, kind FROM evidence WHERE date BETWEEN ? AND ?',
    from,
    to,
  );

export const listEvidenceBetween = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<RecapEvidence>('SELECT date, source, kind FROM evidence WHERE date BETWEEN ? AND ?', from, to);

/**
 * Sets summed per day, exercise and source, so a year of history comes back as a few hundred rows.
 * See `SetTotal`.
 */
export const listSetTotalsBetween = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<SetTotal>(
    `SELECT date, exercise, source, COUNT(*) AS sets, SUM(weight_kg * reps) AS rawVolume,
       MAX(CASE WHEN weight_kg > 0 AND reps > 0 THEN weight_kg END) AS heaviestKg,
       MAX(CASE WHEN weight_kg > 0 AND reps > 0 THEN weight_kg * (1 + reps / 30.0) END) AS bestE1rm
     FROM set_logs WHERE date BETWEEN ? AND ? GROUP BY date, exercise, source`,
    from,
    to,
  );

/** Each exercise's heaviest Titan set and best e1RM (Epley) before a date: what a period's PRs must beat. */
export const listTitanBestsBefore = (db: SQLiteDatabase, before: LocalDate) =>
  db.getAllAsync<EarlierBest>(
    `SELECT exercise, MAX(weight_kg) AS heaviestKg, MAX(weight_kg * (1 + reps / 30.0)) AS bestE1rm
     FROM set_logs WHERE source = 'titan' AND date < ? AND weight_kg > 0 AND reps > 0 GROUP BY exercise`,
    before,
  );

/** The last day before `before` with any sets, or null: what a day's volume is compared with. */
export const lastTrainedBefore = async (db: SQLiteDatabase, before: LocalDate) =>
  (await db.getFirstAsync<{ date: LocalDate | null }>('SELECT MAX(date) AS date FROM set_logs WHERE date < ?', before))
    ?.date ?? null;

/** The first day with any sets or evidence, or null for an empty database: how far back recaps go. */
export const firstRecordedDate = async (db: SQLiteDatabase) =>
  (
    await db.getFirstAsync<{ date: LocalDate | null }>(
      'SELECT MIN(date) AS date FROM (SELECT MIN(date) AS date FROM set_logs UNION ALL SELECT MIN(date) FROM evidence)',
    )
  )?.date ?? null;

export type DaySet = SetLog & { source: SetSource };

/** Every set on a day from both sources, in the order they were done. */
export const listDaySets = (db: SQLiteDatabase, date: LocalDate) =>
  db.getAllAsync<DaySet>(
    `SELECT id, exercise, set_index AS setIndex, weight_kg AS weightKg, reps, source
     FROM set_logs WHERE date = ? ORDER BY completed_at, set_index`,
    date,
  );

// A walk logged by hand and sent to Garmin comes back from Garmin, and from Strava if Garmin
// forwards it, as a walk of the same length on the same day. That copy is left out, so the
// hand-logged walk counts once whichever source wins.
const notSentWalkCopy = `NOT (source != 'manual' AND kind = 'walk' AND EXISTS (
         SELECT 1 FROM evidence logged WHERE logged.source = 'manual' AND logged.kind = 'walk' AND logged.garmin_sent = 1
           AND logged.date = evidence.date AND ABS(logged.duration_min - evidence.duration_min) < 1
       ))`;

/** Every synced or ticked activity on a day, without the synced copies of hand-logged walks. */
export const listDayEvidence = (db: SQLiteDatabase, date: LocalDate) =>
  db.getAllAsync<Omit<Evidence, 'date'>>(
    `SELECT source, kind, run_type AS runType, external_id AS externalId, duration_min AS durationMin,
       distance_km AS distanceKm
     FROM evidence WHERE date = ? AND ${notSentWalkCopy} ORDER BY kind, source`,
    date,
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

/**
 * One source's sync record: its last good sync (when, and how many items it imported) and its
 * last failure. A good sync clears the failure; a failure keeps the last good sync.
 */
export type SyncRun = {
  syncedAt: string | null;
  imported: number | null;
  failedAt: string | null;
  error: string | null;
};

export const getSyncRun = (db: SQLiteDatabase, source: ActivitySource) =>
  db.getFirstAsync<SyncRun>(
    'SELECT synced_at AS syncedAt, imported, failed_at AS failedAt, error FROM sync_runs WHERE source = ?',
    source,
  );

export const recordSyncSuccess = (db: SQLiteDatabase, source: ActivitySource, syncedAt: string, imported: number) =>
  db.runAsync(
    `INSERT INTO sync_runs (source, synced_at, imported) VALUES (?, ?, ?)
     ON CONFLICT (source) DO UPDATE SET synced_at = excluded.synced_at, imported = excluded.imported,
       failed_at = NULL, error = NULL`,
    source,
    syncedAt,
    imported,
  );

export const recordSyncFailure = (db: SQLiteDatabase, source: ActivitySource, failedAt: string, error: string) =>
  db.runAsync(
    `INSERT INTO sync_runs (source, failed_at, error) VALUES (?, ?, ?)
     ON CONFLICT (source) DO UPDATE SET failed_at = excluded.failed_at, error = excluded.error`,
    source,
    failedAt,
    error,
  );

/** Stores a day's step count, replacing an earlier count for the same day as the day fills in. */
export const upsertSteps = (db: SQLiteDatabase, { date, steps, goal }: DailySteps) =>
  db.runAsync(
    'INSERT INTO daily_steps (date, steps, goal) VALUES (?, ?, ?) ON CONFLICT (date) DO UPDATE SET steps = excluded.steps, goal = excluded.goal',
    date,
    steps,
    goal,
  );

// For steps, a synced walk matching any walk logged by hand is its copy, sent or not: the other
// phone may have sent it before this one heard.
const notLoggedWalkCopy = `NOT (source != 'manual' AND EXISTS (
         SELECT 1 FROM evidence logged WHERE logged.source = 'manual' AND logged.kind = 'walk'
           AND logged.date = evidence.date AND ABS(logged.duration_min - evidence.duration_min) < 1
       ))`;

/**
 * Daily steps: Garmin's count plus the steps of walks no watch recorded: walks logged by hand, and
 * walks that reached Garmin another way, such as an uploaded file. Garmin's daily count only
 * includes what the watch recorded, and Garmin's copy of a walk Titan sent is left out, so nothing
 * counts twice.
 */
export const listStepsBetween = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<DailySteps>(
    `SELECT date, SUM(steps) AS steps, MAX(goal) AS goal FROM (
       SELECT date, steps, goal FROM daily_steps
       UNION ALL
       SELECT date, steps, NULL AS goal FROM evidence WHERE kind = 'walk' AND steps IS NOT NULL AND ${notLoggedWalkCopy}
     ) WHERE date BETWEEN ? AND ? GROUP BY date ORDER BY date`,
    from,
    to,
  );

/** The latest day with a stored step count, or null before the first steps pull. */
export const latestStepsDate = async (db: SQLiteDatabase) =>
  (await db.getFirstAsync<{ date: LocalDate | null }>('SELECT MAX(date) AS date FROM daily_steps'))?.date ?? null;

/** Sets logged in Titan on a day; a watch's imported sets aren't counted. */
export const countTitanSetsOn = async (db: SQLiteDatabase, date: LocalDate) =>
  (await db.getFirstAsync<{ count: number }>("SELECT COUNT(*) AS count FROM set_logs WHERE source = 'titan' AND date = ?", date))?.count ?? 0;

/** What the website last accepted: the summary without its timestamp, and the shared history. */
export const getSiteState = async (db: SQLiteDatabase) =>
  (await db.getFirstAsync<{ publishedSummary: string | null; syncedBackup: string | null }>(
    'SELECT published_summary AS publishedSummary, synced_backup AS syncedBackup FROM site_state WHERE id = 1',
  )) ?? { publishedSummary: null, syncedBackup: null };

export const setPublishedSummary = (db: SQLiteDatabase, summary: string) =>
  db.runAsync(
    'INSERT INTO site_state (id, published_summary) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET published_summary = excluded.published_summary',
    summary,
  );

export const setSyncedBackup = (db: SQLiteDatabase, backup: string) =>
  db.runAsync(
    'INSERT INTO site_state (id, synced_backup) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET synced_backup = excluded.synced_backup',
    backup,
  );

/**
 * Walks per day. Garmin and Strava often report the same walk, so each day counts one source's
 * walks, Strava's first, as the runs do. Walks logged by hand are added on top, since no watch
 * recorded them, in place of the copies that come back once they are sent to Garmin.
 */
export const listWalksBetween = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<DayWalks>(
    `WITH walks AS (
       SELECT * FROM evidence WHERE kind = 'walk' AND date BETWEEN ? AND ? AND ${notSentWalkCopy}
     ),
     by_source AS (
       SELECT date, COUNT(*) AS walks, SUM(COALESCE(duration_min, 0)) AS minutes, SUM(COALESCE(distance_km, 0)) AS km,
         ROW_NUMBER() OVER (PARTITION BY date ORDER BY CASE source WHEN 'strava' THEN 0 ELSE 1 END) AS rank
       FROM walks WHERE source != 'manual' GROUP BY date, source
     ),
     picked AS (
       SELECT date, walks, minutes, km FROM by_source WHERE rank = 1
       UNION ALL
       SELECT date, COUNT(*), SUM(COALESCE(duration_min, 0)), SUM(COALESCE(distance_km, 0)) FROM walks WHERE source = 'manual' GROUP BY date
     )
     SELECT date, SUM(walks) AS walks, SUM(minutes) AS minutes, SUM(km) AS km FROM picked GROUP BY date ORDER BY date`,
    from,
    to,
  );

/**
 * Each day's strength sessions and runs from one source, added up. Strava and Garmin both report
 * the same watch activity, so a day takes Strava's, then Garmin's, then manually logged ones. As
 * in `listRuns`, a copy with no duration (a recording stopped at once) goes last.
 */
export const listActivityTotalsBetween = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<DayActivityTotal>(
    `WITH by_source AS (
       SELECT date, kind, SUM(COALESCE(duration_min, 0)) AS minutes, SUM(COALESCE(distance_km, 0)) AS km,
         MAX(COALESCE(distance_km, 0)) AS longestKm,
         ROW_NUMBER() OVER (
           PARTITION BY date, kind
           ORDER BY SUM(COALESCE(duration_min, 0)) = 0 AND source != 'manual', CASE source WHEN 'strava' THEN 0 WHEN 'garmin' THEN 1 ELSE 2 END
         ) AS rank
       FROM evidence WHERE kind IN ('strength', 'run') AND date BETWEEN ? AND ? GROUP BY date, kind, source
     )
     SELECT date, kind, minutes, km, longestKm FROM by_source WHERE rank = 1 ORDER BY date`,
    from,
    to,
  );

/** Days with a gym check-in, per year, up to and including `to`. GymMaster history goes back years. */
export const listVisitYears = (db: SQLiteDatabase, to: LocalDate) =>
  db.getAllAsync<{ year: string; visits: number }>(
    "SELECT substr(date, 1, 4) AS year, COUNT(DISTINCT date) AS visits FROM evidence WHERE kind = 'visit' AND date <= ? GROUP BY year ORDER BY year",
    to,
  );

/** Sets logged in Titan per day, newest first: where the site looks for the last session. */
export const listTitanSetCountsBetween = (db: SQLiteDatabase, from: LocalDate, to: LocalDate) =>
  db.getAllAsync<{ date: LocalDate; count: number }>(
    "SELECT date, COUNT(*) AS count FROM set_logs WHERE source = 'titan' AND date BETWEEN ? AND ? GROUP BY date ORDER BY date DESC",
    from,
    to,
  );

/**
 * Days with sets logged in Titan, no strength activity from Garmin and nothing sent to Garmin yet:
 * sessions done without the watch, which Garmin Connect doesn't have.
 */
export const listDaysMissingFromGarmin = async (db: SQLiteDatabase) =>
  (
    await db.getAllAsync<{ date: LocalDate }>(
      `SELECT DISTINCT date FROM set_logs WHERE source = 'titan'
         AND date NOT IN (SELECT date FROM evidence WHERE source = 'garmin' AND kind = 'strength')
         AND date NOT IN (SELECT date FROM garmin_sent)
       ORDER BY date`,
    )
  ).map((row) => row.date);

export const markSentToGarmin = (db: SQLiteDatabase, date: LocalDate) =>
  db.runAsync('INSERT OR IGNORE INTO garmin_sent (date) VALUES (?)', date);

/** A day's Titan sets with when each was ticked off, oldest first. */
export const listTitanSetTimesOn = (db: SQLiteDatabase, date: LocalDate) =>
  db.getAllAsync<{ exercise: string; weightKg: number; reps: number; completedAt: string }>(
    "SELECT exercise, weight_kg AS weightKg, reps, completed_at AS completedAt FROM set_logs WHERE date = ? AND source = 'titan' ORDER BY completed_at",
    date,
  );

export type LoggedWalk = { date: LocalDate; startedAt: string; minutes: number; km: number; steps: number };

/** A walk done without the watch. Its start time is its id, so two walks a day stay apart. */
export const logWalk = (db: SQLiteDatabase, walk: LoggedWalk) =>
  db.runAsync(
    "INSERT INTO evidence (date, source, kind, external_id, duration_min, distance_km, steps) VALUES (?, 'manual', 'walk', ?, ?, ?, ?)",
    walk.date,
    walk.startedAt,
    walk.minutes,
    walk.km,
    walk.steps,
  );

/** Walks logged by hand that Garmin Connect doesn't have yet, oldest first. */
export const listWalksMissingFromGarmin = (db: SQLiteDatabase) =>
  db.getAllAsync<LoggedWalk>(
    `SELECT date, external_id AS startedAt, duration_min AS minutes, distance_km AS km, steps FROM evidence
     WHERE source = 'manual' AND kind = 'walk' AND garmin_sent = 0 AND steps IS NOT NULL ORDER BY external_id`,
  );

export const markWalkSentToGarmin = (db: SQLiteDatabase, startedAt: string) =>
  db.runAsync("UPDATE evidence SET garmin_sent = 1 WHERE source = 'manual' AND kind = 'walk' AND external_id = ?", startedAt);
