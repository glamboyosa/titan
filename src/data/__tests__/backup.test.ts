import { exportBackup, importBackup, parseBackup } from '@/data/backup';
import { addAway, initializeDatabase, insertSet, listAway, listSetsOn, schemaVersion, tickRun } from '@/data/db';
import { openTestDatabase } from '@/integrations/test-utils';

const seeded = async () => {
  const { db } = openTestDatabase();
  await initializeDatabase(db);
  await insertSet(db, { date: '2026-11-30', exercise: 'Leg press', setIndex: 1, weightKg: 100, reps: 10 });
  await addAway(db, { startDate: '2026-12-04', endDate: '2026-12-07', note: 'Trip' });
  await tickRun(db, '2026-11-30', 'easy');
  return db;
};

describe('backup', () => {
  it('round-trips the history into a fresh database', async () => {
    const backup = await exportBackup(await seeded());
    const { db: fresh } = openTestDatabase();
    await initializeDatabase(fresh);

    await importBackup(fresh, parseBackup(JSON.stringify(backup)));

    expect(await listSetsOn(fresh, '2026-11-30')).toMatchObject([{ exercise: 'Leg press', weightKg: 100, reps: 10 }]);
    expect(await listAway(fresh)).toMatchObject([{ startDate: '2026-12-04', endDate: '2026-12-07', note: 'Trip' }]);
  });

  it('replaces what was there rather than adding to it', async () => {
    const db = await seeded();
    const backup = await exportBackup(db);
    await importBackup(db, backup);
    expect(await listSetsOn(db, '2026-11-30')).toHaveLength(1);
  });

  it('rejects files from another app or another database version', () => {
    expect(() => parseBackup('{"app":"other"}')).toThrow('Not a Titan export');
    expect(() => parseBackup(JSON.stringify({ app: 'titan', schemaVersion: schemaVersion + 1, tables: {} }))).toThrow(
      'database version',
    );
    expect(() => parseBackup(JSON.stringify({ app: 'titan', schemaVersion: 3, tables: {} }))).toThrow('database version');
  });

  it('reads an export from version 4, whose tables are unchanged', () => {
    const tables = { blocks: [], away: [], set_logs: [], evidence: [] };
    expect(parseBackup(JSON.stringify({ app: 'titan', schemaVersion: 4, exportedAt: '2026-11-30T00:00:00Z', tables })).tables).toEqual(tables);
  });

  it('refuses a column that the table does not have, so file text never becomes SQL', async () => {
    const db = await seeded();
    const backup = await exportBackup(db);
    backup.tables.away = [{ id: 9, 'start_date) VALUES (1); DROP TABLE away; --': '2026-01-01' }];
    await expect(importBackup(db, backup)).rejects.toThrow("doesn't exist");
    expect(await listAway(db)).toHaveLength(1);
  });
});
