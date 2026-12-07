import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { exportBackup } from '@/data/backup';
import { initializeDatabase, insertSet, listSetsOn } from '@/data/db';
import { syncWithSite } from '@/integrations/site';
import { fakeResponse, mockFetch, openTestDatabase } from '@/integrations/test-utils';

const mockStored = new Map<string, string>();
jest.mock('@/integrations/secure-storage', () => ({
  getItemAsync: async (key: string) => mockStored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockStored.set(key, value),
  deleteItemAsync: async (key: string) => void mockStored.delete(key),
}));
jest.mock('@/integrations/sync-log', () => ({ logSync: jest.fn() }));
const mockKv = new Map<string, string>();
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: {
    getItemAsync: async (key: string) => mockKv.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void mockKv.set(key, value),
  },
}));

const now = new Date('2026-12-01T09:00:00.000Z');

const phone = async () => {
  const { db } = openTestDatabase();
  await initializeDatabase(db);
  return db;
};

const bodyOf = (call: unknown[]) => JSON.parse((call[1] as { body: string }).body);

/** The shared copy's shape: each table's columns once, rows as arrays. */
const packed = (backup: Awaited<ReturnType<typeof exportBackup>>) => ({
  ...backup,
  tables: Object.fromEntries(
    Object.entries(backup.tables).map(([table, rows]) => {
      const columns = Object.keys(rows[0] ?? {}).filter((name) => name !== 'id' || table === 'blocks');
      return [table, { columns, rows: rows.map((row) => columns.map((name) => row[name] ?? null)) }];
    }),
  ),
});
const puts = (fetchMock: ReturnType<typeof mockFetch>, path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => url.endsWith(path) && init?.method === 'PUT');

describe('syncWithSite', () => {
  beforeEach(() => {
    mockStored.clear();
    mockKv.clear();
    mockStored.set('site.token', 'test-token-long-enough');
  });

  it('does nothing without a saved token', async () => {
    mockStored.clear();
    const fetchMock = mockFetch();
    expect(await syncWithSite(await phone(), now)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads the first snapshot, then skips uploads while nothing changed', async () => {
    const db = await phone();
    await insertSet(db, { date: '2026-11-30', exercise: 'Leg press', setIndex: 1, weightKg: 100, reps: 10 });
    let shared: { revision: number; backup: unknown } = { revision: 0, backup: null };
    const fetchMock = mockFetch();
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith('/api/titan/sync') && init?.method === 'PUT') {
        shared = { revision: shared.revision + 1, backup: JSON.parse(init.body as string).backup };
        return fakeResponse({ status: 'saved', revision: shared.revision });
      }
      if (url.endsWith('/api/titan/sync')) return fakeResponse(shared);
      return fakeResponse({ status: 'saved' });
    });

    expect(await syncWithSite(db, now)).toBe(false);
    expect(fetchMock.mock.calls[0][1]?.headers.Authorization).toBe('Bearer test-token-long-enough');
    expect(bodyOf(puts(fetchMock, '/api/titan/sync')[0]).baseRevision).toBe(0);
    expect(bodyOf(puts(fetchMock, '/api/titan/summary')[0])).toMatchObject({ version: 1, timeZone: expect.any(String) });
    // 1 December: the year so far is 335 days, and 30 November had a logged set.
    const wrapped = bodyOf(puts(fetchMock, '/api/titan/wrapped')[0]);
    expect(wrapped).toMatchObject({ version: 1, year: '2026', through: '2026-12-01', activeDays: 1, lifting: { sets: 1, since: '2026-11-30' } });
    expect(wrapped.days).toHaveLength(335);
    expect(wrapped.days.at(-2)).toBe('1');

    await syncWithSite(db, now);
    expect(puts(fetchMock, '/api/titan/sync')).toHaveLength(1);
    expect(puts(fetchMock, '/api/titan/summary')).toHaveLength(1);
    expect(puts(fetchMock, '/api/titan/wrapped')).toHaveLength(1);
  });

  it('logs a failed Wrapped, still reports a merged history, and sends the Wrapped again next sync', async () => {
    const db = await phone();
    const other = await phone();
    await insertSet(other, { date: '2026-11-29', exercise: 'Row', setIndex: 1, weightKg: 40, reps: 10 });
    const otherBackup = packed(await exportBackup(other));
    const fetchMock = mockFetch();
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith('/api/titan/sync') && init?.method !== 'PUT') return fakeResponse({ revision: 1, backup: otherBackup });
      if (url.endsWith('/api/titan/wrapped') && puts(fetchMock, '/api/titan/wrapped').length === 1) {
        return fakeResponse('missing', { status: 404 });
      }
      return fakeResponse({ status: 'saved', revision: 2 });
    });

    expect(await syncWithSite(db, now)).toBe(true);
    expect(puts(fetchMock, '/api/titan/summary')).toHaveLength(1);
    await syncWithSite(db, now);
    expect(puts(fetchMock, '/api/titan/wrapped')).toHaveLength(2);
  });

  it('merges another phone’s upload and tries again when it lost the race', async () => {
    const db = await phone();
    const other = await phone();
    await insertSet(other, { date: '2026-11-29', exercise: 'Row', setIndex: 1, weightKg: 40, reps: 10 });
    const otherBackup = await exportBackup(other);
    const fetchMock = mockFetch();
    fetchMock
      .mockResolvedValueOnce(fakeResponse({ revision: 0, backup: null }))
      .mockResolvedValueOnce(fakeResponse({ status: 'stale' }, { status: 409 }))
      .mockResolvedValueOnce(fakeResponse({ revision: 1, backup: packed(otherBackup) }))
      .mockResolvedValue(fakeResponse({ status: 'saved', revision: 2 }));

    // Merging the other phone's row is a change here, even though this phone then uploads it back.
    await insertSet(db, { date: '2026-11-30', exercise: 'Leg press', setIndex: 1, weightKg: 100, reps: 10 });
    expect(await syncWithSite(db, now)).toBe(true);

    expect(await listSetsOn(db, '2026-11-29')).toMatchObject([{ exercise: 'Row' }]);
    const uploads = puts(fetchMock, '/api/titan/sync');
    expect(uploads.map((call) => bodyOf(call).baseRevision)).toEqual([0, 1]);
    const sets = bodyOf(uploads[1]).backup.tables.set_logs;
    expect(sets.rows).toHaveLength(2);
    // Row ids differ between phones, so the shared copy leaves them out.
    expect(sets.columns).not.toContain('id');
  });

  it('keeps a failed summary pending and sends it again on the next sync', async () => {
    const db = await phone();
    const fetchMock = mockFetch();
    fetchMock.mockImplementation(async (url, init) => {
      if (url.endsWith('/api/titan/sync') && init?.method !== 'PUT') return fakeResponse({ revision: 0, backup: null });
      if (url.endsWith('/api/titan/summary') && puts(fetchMock, '/api/titan/summary').length === 1) {
        return fakeResponse('down', { status: 500 });
      }
      return fakeResponse({ status: 'saved', revision: 1 });
    });

    await expect(syncWithSite(db, now)).rejects.toThrow('Summary upload failed with 500');
    await syncWithSite(db, now);
    expect(puts(fetchMock, '/api/titan/summary')).toHaveLength(2);
  });

  it('still publishes the summary when sharing the history fails', async () => {
    const db = await phone();
    const fetchMock = mockFetch();
    fetchMock.mockImplementation(async (url) =>
      url.endsWith('/api/titan/sync') ? fakeResponse('down', { status: 503 }) : fakeResponse({ status: 'saved' }),
    );

    await expect(syncWithSite(db, now)).rejects.toThrow('Site sync read failed with 503');
    expect(puts(fetchMock, '/api/titan/summary')).toHaveLength(1);
  });
});
