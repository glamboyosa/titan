import { exportBackup, importBackup, mergeBackup, parseBackup } from '@/data/backup';
import { addAway, deleteAway, deleteSet, initializeDatabase, insertSet, listAway, listBlocks, listStepsBetween, setRunType, upsertSteps, listRuns, listSetsBetween, listSetsOn, replaceGarminSets, saveMovesWithSets, schemaVersion, tickRun } from '@/data/db';
import { titanBuild } from '@/data/titan-build';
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
    expect(parseBackup(JSON.stringify({ app: 'titan', schemaVersion: 4, exportedAt: '2026-11-30T00:00:00Z', tables })).tables).toEqual({
      ...tables,
      deletions: [],
      daily_steps: [],
    });
  });

  it('refuses a column that the table does not have, so file text never becomes SQL', async () => {
    const db = await seeded();
    const backup = await exportBackup(db);
    backup.tables.away = [{ id: 9, 'start_date) VALUES (1); DROP TABLE away; --': '2026-01-01' }];
    await expect(importBackup(db, backup)).rejects.toThrow("doesn't exist");
    expect(await listAway(db)).toHaveLength(1);
  });
});

describe('mergeBackup', () => {
  it('adds the other phone’s sets and runs and keeps what this phone already has', async () => {
    const iphone = await exportBackup(await seeded());
    const { db: pixel } = openTestDatabase();
    await initializeDatabase(pixel);
    await insertSet(pixel, { date: '2026-11-29', exercise: 'Lat pulldown', setIndex: 1, weightKg: 50, reps: 10 });

    expect(await mergeBackup(pixel, parseBackup(JSON.stringify(iphone)))).toEqual({ sets: 1, activities: 1 });

    expect(await listSetsOn(pixel, '2026-11-29')).toMatchObject([{ exercise: 'Lat pulldown' }]);
    expect(await listSetsOn(pixel, '2026-11-30')).toMatchObject([{ exercise: 'Leg press', weightKg: 100 }]);
    expect(await listRuns(pixel, '2026-11-30', '2026-11-30')).toMatchObject([{ runType: 'easy' }]);
    expect(await listAway(pixel)).toHaveLength(1);
  });

  it('moves a logged session on the other phone without doubling its sets', async () => {
    const iphone = await seeded();
    const base = await exportBackup(iphone);
    const { db: pixel } = openTestDatabase();
    await initializeDatabase(pixel);
    await mergeBackup(pixel, base);
    const moves = [{ from: '2026-11-30', to: '2026-12-01' }];
    await saveMovesWithSets(iphone, titanBuild, moves, '2026-11-30', '2026-12-01');

    await mergeBackup(pixel, await exportBackup(iphone), base);
    await mergeBackup(iphone, await exportBackup(pixel), base);

    for (const phone of [iphone, pixel]) {
      expect(await listSetsOn(phone, '2026-11-30')).toEqual([]);
      expect(await listSetsOn(phone, '2026-12-01')).toHaveLength(1);
      expect((await listBlocks(phone))[0].moves).toEqual(moves);
    }
  });

  it('drops a watch’s copy of a day once that day has sets logged in Titan', async () => {
    const iphone = await exportBackup(await seeded());
    const { db: pixel } = openTestDatabase();
    await initializeDatabase(pixel);
    await replaceGarminSets(pixel, '2026-11-30', [
      { exercise: 'Leg press', setIndex: 1, weightKg: 100, reps: 10, completedAt: '2026-11-30T10:00:00Z' },
    ]);

    expect((await listSetsBetween(pixel, '2026-11-30', '2026-11-30')).map((set) => set.source)).toEqual(['garmin']);

    await mergeBackup(pixel, iphone);

    expect((await listSetsBetween(pixel, '2026-11-30', '2026-11-30')).map((set) => set.source)).toEqual(['titan']);
  });

  it('adds nothing twice when the same file is imported again', async () => {
    const db = await seeded();
    const backup = await exportBackup(db);
    expect(await mergeBackup(db, backup)).toEqual({ sets: 0, activities: 0 });
    expect(await listSetsOn(db, '2026-11-30')).toHaveLength(1);
    expect(await listAway(db)).toHaveLength(1);
  });

  it('removes what the other phone deleted, and doesn’t bring it back to that phone', async () => {
    const iphoneDb = await seeded();
    const { db: pixel } = openTestDatabase();
    await initializeDatabase(pixel);
    await mergeBackup(pixel, parseBackup(JSON.stringify(await exportBackup(iphoneDb))));
    const pixelBeforeDelete = await exportBackup(pixel);

    const [set] = await listSetsOn(iphoneDb, '2026-11-30');
    await deleteSet(iphoneDb, set.id);
    await deleteAway(iphoneDb, (await listAway(iphoneDb))[0].id);
    await mergeBackup(pixel, parseBackup(JSON.stringify(await exportBackup(iphoneDb))));

    expect(await listSetsOn(pixel, '2026-11-30')).toEqual([]);
    expect(await listAway(pixel)).toEqual([]);

    // The iPhone hears back from the Pixel's copy from before the delete reached it.
    await mergeBackup(iphoneDb, parseBackup(JSON.stringify(pixelBeforeDelete)));
    expect(await listSetsOn(iphoneDb, '2026-11-30')).toEqual([]);
    expect(await listAway(iphoneDb)).toEqual([]);
  });

  it('keeps watch sets out of the deletion markers, since each phone rebuilds them from Garmin', async () => {
    const db = await seeded();
    await replaceGarminSets(db, '2026-11-28', [{ exercise: 'Row', setIndex: 1, weightKg: 40, reps: 10, completedAt: '2026-11-28T10:00:00Z' }]);
    await replaceGarminSets(db, '2026-11-28', []);
    expect((await exportBackup(db)).tables.deletions).toEqual([]);
  });

  it('takes the other phone’s edit when this phone hasn’t changed the entry since they last agreed', async () => {
    const iphone = await seeded();
    const { db: pixel } = openTestDatabase();
    await initializeDatabase(pixel);
    await mergeBackup(pixel, await exportBackup(iphone));
    const agreed = await exportBackup(pixel);

    await setRunType(iphone, '2026-11-30', 'long');
    await mergeBackup(pixel, await exportBackup(iphone), agreed);
    expect(await listRuns(pixel, '2026-11-30', '2026-11-30')).toMatchObject([{ runType: 'long' }]);

    // An edit made here since the phones agreed wins over the other phone's older copy.
    await setRunType(pixel, '2026-11-30', 'speed');
    await mergeBackup(pixel, agreed, agreed);
    expect(await listRuns(pixel, '2026-11-30', '2026-11-30')).toMatchObject([{ runType: 'speed' }]);
  });

  it('keeps an entry added back after a delete, on this phone and the next merge', async () => {
    const db = await seeded();
    const [trip] = await listAway(db);
    await deleteAway(db, trip.id);
    const agreed = await exportBackup(db);

    await addAway(db, { startDate: '2026-12-04', endDate: '2026-12-07', note: 'Trip' });
    await mergeBackup(db, agreed, agreed);

    expect(await listAway(db)).toMatchObject([{ startDate: '2026-12-04', note: 'Trip' }]);
  });

  it('keeps an entry the other phone added back after both phones had deleted it', async () => {
    const iphone = await seeded();
    const [trip] = await listAway(iphone);
    await deleteAway(iphone, trip.id);
    const agreed = await exportBackup(iphone);
    const { db: pixel } = openTestDatabase();
    await initializeDatabase(pixel);
    await mergeBackup(pixel, agreed);

    await addAway(pixel, { startDate: '2026-12-04', endDate: '2026-12-07', note: 'Trip' });
    const pixelUpload = await exportBackup(pixel);
    await mergeBackup(iphone, pixelUpload, agreed);
    expect(await listAway(iphone)).toMatchObject([{ note: 'Trip' }]);

    // The Pixel then hears back from the iPhone and keeps the trip too.
    await mergeBackup(pixel, await exportBackup(iphone), pixelUpload);
    expect(await listAway(pixel)).toMatchObject([{ note: 'Trip' }]);
  });

  it('brings the other phone’s steps, for a phone without Garmin connected', async () => {
    const iphone = await seeded();
    await upsertSteps(iphone, { date: '2026-11-30', steps: 6400, goal: 8000 });
    const { db: pixel } = openTestDatabase();
    await initializeDatabase(pixel);

    await mergeBackup(pixel, await exportBackup(iphone));

    expect(await listStepsBetween(pixel, '2026-11-30', '2026-11-30')).toEqual([{ date: '2026-11-30', steps: 6400, goal: 8000 }]);
  });
});
