import { jest } from '@jest/globals';
import type { SQLiteDatabase } from 'expo-sqlite';

type FakeResponse = {
  status: number;
  ok: boolean;
  url: string;
  headers: { get: (name: string) => string | null };
  json: () => Promise<unknown>;
  text: () => Promise<string>;
};

/** Builds the slice of a fetch Response the clients read. */
export const fakeResponse = (
  body: unknown,
  { status = 200, url = '', contentType = 'application/json' } = {},
): FakeResponse => ({
  status,
  ok: status >= 200 && status < 300,
  url,
  headers: { get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null) },
  json: async () => body,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

/** The request parts the tests inspect; the clients pass more than this. */
type FakeInit = { method: string; headers: Record<string, string>; body: string | URLSearchParams };

export const mockFetch = () => {
  const fetchMock = jest.fn<(url: string, init: FakeInit) => Promise<FakeResponse>>();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
};

/** Expiry a given number of seconds from now, in Unix seconds. */
export const secondsFromNow = (seconds: number) => Math.floor(Date.now() / 1000) + seconds;

// Node's built-in SQLite, typed by hand: the app's tsconfig leaves out Node's types.
type Statement = {
  run: (...values: unknown[]) => unknown;
  all: (...values: unknown[]) => unknown[];
  get: (...values: unknown[]) => unknown;
};
export type NodeDatabase = { exec: (sql: string) => void; prepare: (sql: string) => Statement };
const { DatabaseSync } = jest.requireActual<{ DatabaseSync: new (path: string) => NodeDatabase }>('node:sqlite');

/** The slice of expo-sqlite's async API the data layer uses, over a real in-memory SQLite. */
export const openTestDatabase = () => {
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
    // One connection in tests, so the exclusive transaction hands the task the same database.
    withExclusiveTransactionAsync: async (task: (txn: unknown) => Promise<void>) => db.withTransactionAsync(() => task(db)),
  };
  return { db: db as unknown as SQLiteDatabase, sqlite };
};
