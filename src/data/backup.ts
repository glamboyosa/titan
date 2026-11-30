import type { SQLiteDatabase } from 'expo-sqlite';

import { schemaVersion } from '@/data/db';

/**
 * The tables that hold the user's training history. Sync bookkeeping and credentials are left out:
 * a backup moves history between devices, never logins.
 */
const tables = ['blocks', 'away', 'set_logs', 'evidence'] as const;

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
  for (const table of tables) {
    const rows = data[table];
    if (!Array.isArray(rows) || !rows.every(isRow)) throw new Error(`Export table ${table} is malformed`);
  }
  return candidate as Backup;
};

/**
 * Replaces the history tables with a backup's rows in one transaction. Column names come from the
 * file, so each one is checked against the table's real columns before it reaches SQL.
 */
export const importBackup = async (db: SQLiteDatabase, backup: Backup) => {
  const columns = new Map<Table, Set<string>>();
  for (const table of tables) {
    const info = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    columns.set(table, new Set(info.map((column) => column.name)));
  }

  await db.withTransactionAsync(async () => {
    for (const table of tables) {
      await db.runAsync(`DELETE FROM ${table}`);
      const allowed = columns.get(table);
      for (const row of backup.tables[table]) {
        const names = Object.keys(row);
        const unknown = names.find((name) => !allowed?.has(name));
        if (unknown) throw new Error(`Export column ${table}.${unknown} doesn't exist`);
        await db.runAsync(
          `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
          ...names.map((name) => row[name]),
        );
      }
    }
  });
};
