import type { SQLiteDatabase } from 'expo-sqlite';

import { schemaVersion } from '@/data/db';

/**
 * The tables that hold the user's training history and daily steps, plus the markers of deleted
 * rows. Sync bookkeeping and credentials are left out: a backup moves history between devices,
 * never logins. Steps travel too, so a phone without Garmin connected still shows them.
 */
const tables = ['blocks', 'away', 'set_logs', 'evidence', 'daily_steps', 'deletions'] as const;

type Table = (typeof tables)[number];

type Row = Record<string, string | number | null>;

export type Backup = { app: 'titan'; schemaVersion: number; exportedAt: string; tables: Record<Table, Row[]> };

export const exportBackup = async (db: SQLiteDatabase): Promise<Backup> => {
  const rows = await Promise.all(tables.map((table) => db.getAllAsync<Row>(`SELECT * FROM ${table}`)));
  return {
    app: 'titan',
    schemaVersion,
    exportedAt: new Date().toISOString(),
    tables: Object.fromEntries(tables.map((table, index) => [table, rows[index]])) as Record<Table, Row[]>,
  };
};

const isCell = (value: unknown) => value === null || typeof value === 'string' || typeof value === 'number';

const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every(isCell);

// The exported tables have kept their columns since database version 4.
const oldestReadableVersion = 4;

/** Parses an exported file once, at the boundary. Rejects files from another app or an unreadable version. */
export const parseBackup = (text: string): Backup => {
  const json: unknown = JSON.parse(text);
  if (typeof json !== 'object' || json === null) throw new Error('Not a Titan export');
  const candidate = json as Partial<Backup>;
  if (candidate.app !== 'titan') throw new Error('Not a Titan export');
  const version = candidate.schemaVersion;
  if (typeof version !== 'number' || version < oldestReadableVersion || version > schemaVersion) {
    throw new Error(`Export is from database version ${candidate.schemaVersion}; this app uses ${schemaVersion}`);
  }
  const data = candidate.tables;
  if (typeof data !== 'object' || data === null) throw new Error('Export has no tables');
  // Exports from before database version 6 have no deletion markers.
  if (version < 6) data.deletions ??= [];
  // Steps joined the export in database version 8.
  if (version < 8) data.daily_steps ??= [];
  for (const table of tables) {
    const rows = data[table];
    if (!Array.isArray(rows) || !rows.every(isRow)) throw new Error(`Export table ${table} is malformed`);
  }
  return candidate as Backup;
};

const readColumns = async (db: SQLiteDatabase) => {
  const columns = new Map<Table, Set<string>>();
  for (const table of tables) {
    const info = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    columns.set(table, new Set(info.map((column) => column.name)));
  }
  return columns;
};

/** The row's column names, each checked against the table so file text never becomes SQL. */
const checkedNames = (table: Table, row: Row, allowed: Set<string> | undefined) => {
  const names = Object.keys(row);
  const unknown = names.find((name) => !allowed?.has(name));
  if (unknown) throw new Error(`Export column ${table}.${unknown} doesn't exist`);
  return names;
};

// What makes two rows the same entry on two phones. Row ids differ between devices, so they're
// left out and each phone numbers what it adds.
const sameEntry: Record<Table, string[]> = {
  blocks: ['id'],
  away: ['start_date', 'end_date', 'note'],
  set_logs: ['date', 'exercise', 'set_index', 'completed_at'],
  evidence: ['source', 'external_id'],
  daily_steps: ['date'],
  deletions: ['table_name', 'entry_key'],
};

// The tables whose deletes leave a marker; see migration 6 in db.ts.
const markedTables = new Set<string>(['blocks', 'away', 'set_logs']);

/** A row as comparable text. Row ids differ between phones, so only a block keeps its id (its name). */
export const rowText = (table: string, row: Row) =>
  JSON.stringify(Object.entries(row).filter(([name]) => name !== 'id' || table === 'blocks').sort(([a], [b]) => a.localeCompare(b)));

const entryKey = (table: Table, row: Row) => JSON.stringify(sameEntry[table].map((name) => row[name] ?? null));

/**
 * Adds a backup from another phone to this one in one transaction, keeping everything already
 * here except what either phone deleted. An entry this phone already has, such as the same set or
 * the same synced activity, is skipped. Returns how many sets and activities were added.
 *
 * `base` is the history both phones last agreed on, from the site sync. With it, an entry the
 * other phone edited or removed since then is edited or removed here too, unless this phone
 * changed it as well, and an entry this phone removed isn't added back.
 */
export const mergeBackup = async (db: SQLiteDatabase, backup: Backup, base?: Backup) => {
  const columns = await readColumns(db);
  const added = { sets: 0, activities: 0 };
  const baseRows = new Map(
    tables.flatMap((table) => (base?.tables[table] ?? []).map((row) => [`${table}:${entryKey(table, row)}`, rowText(table, row)] as const)),
  );

  // Exclusive: returning from the file picker starts a sync, whose writes must not land inside
  // this transaction or break it.
  await db.withExclusiveTransactionAsync(async (txn) => {
    // Markers first, so a marker the other phone cleared by adding the entry back is gone before
    // that entry arrives.
    for (const table of ['deletions', ...tables.filter((name) => name !== 'deletions')] as Table[]) {
      const key = sameEntry[table];
      const where = key.map((name) => `${name} IS ?`).join(' AND ');
      // Removed on the other phone since the phones agreed, and unchanged here: remove it here too.
      const remoteKeys = new Set(backup.tables[table].map((row) => entryKey(table, row)));
      for (const row of base?.tables[table] ?? []) {
        if (remoteKeys.has(entryKey(table, row))) continue;
        const keyValues = key.map((name) => row[name] ?? null);
        const existing = await txn.getFirstAsync<Row>(`SELECT * FROM ${table} WHERE ${where}`, ...keyValues);
        if (existing && rowText(table, existing) === rowText(table, row)) await txn.runAsync(`DELETE FROM ${table} WHERE ${where}`, ...keyValues);
      }
      for (const row of backup.tables[table]) {
        const names = checkedNames(table, row, columns.get(table)).filter((name) => name !== 'id' || table === 'blocks');
        const keyValues = key.map((name) => row[name] ?? null);
        const baseText = baseRows.get(`${table}:${entryKey(table, row)}`);
        const existing = await txn.getFirstAsync<Row>(`SELECT * FROM ${table} WHERE ${where}`, ...keyValues);
        if (existing) {
          // Unchanged here since the phones last agreed, so the other phone's edit wins.
          if (base && rowText(table, existing) === baseText && baseText !== rowText(table, row)) {
            await txn.runAsync(
              `UPDATE ${table} SET ${names.map((name) => `${name} = ?`).join(', ')} WHERE ${where}`,
              ...names.map((name) => row[name]),
              ...keyValues,
            );
          }
          continue;
        }
        // Gone here since the phones last agreed: removed on this phone, so it stays removed.
        if (baseText !== undefined) continue;
        const marked = markedTables.has(table)
          ? await txn.getFirstAsync('SELECT 1 FROM deletions WHERE table_name = ? AND entry_key = ?', table, JSON.stringify(keyValues))
          : null;
        if (marked) continue;
        await txn.runAsync(
          `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
          ...names.map((name) => row[name]),
        );
        // Watch sets may be dropped below, so only sets logged in Titan are counted as added.
        if (table === 'set_logs' && row.source === 'titan') added.sets += 1;
        if (table === 'evidence') added.activities += 1;
      }
    }
    // Deleted on either phone stays deleted, even when the other phone still had the row.
    for (const marker of await txn.getAllAsync<{ table_name: string; entry_key: string }>('SELECT table_name, entry_key FROM deletions')) {
      if (!markedTables.has(marker.table_name)) throw new Error(`Export marks a deletion in unknown table ${marker.table_name}`);
      const key = sameEntry[marker.table_name as Table];
      const values: unknown = JSON.parse(marker.entry_key);
      if (!Array.isArray(values) || values.length !== key.length) throw new Error('Export has a malformed deletion marker');
      await txn.runAsync(
        `DELETE FROM ${marker.table_name} WHERE ${key.map((name) => `${name} IS ?`).join(' AND ')}`,
        ...(values as (string | number | null)[]),
      );
    }
    // Sets logged in Titan replace a watch's copy of the same day, as in replaceGarminSets.
    await txn.runAsync(
      "DELETE FROM set_logs WHERE source = 'garmin' AND date IN (SELECT date FROM set_logs WHERE source = 'titan')",
    );
  });
  return added;
};

/**
 * Replaces the history tables with a backup's rows in one transaction. Column names come from the
 * file, so each one is checked against the table's real columns before it reaches SQL.
 */
export const importBackup = async (db: SQLiteDatabase, backup: Backup) => {
  const columns = await readColumns(db);

  await db.withTransactionAsync(async () => {
    for (const table of tables) {
      await db.runAsync(`DELETE FROM ${table}`);
      for (const row of backup.tables[table]) {
        const names = checkedNames(table, row, columns.get(table));
        await db.runAsync(
          `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
          ...names.map((name) => row[name]),
        );
      }
    }
  });
};
