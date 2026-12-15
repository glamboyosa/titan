import { describe, expect, it } from '@jest/globals';

import { addBlock, countTitanSetsOn, deleteBlock, initializeDatabase, insertSet, listBlocks, saveMoves, saveMovesWithSets } from '@/data/db';
import { titanBuild } from '@/data/titan-build';
import { openTestDatabase } from '@/integrations/test-utils';

const next = { ...titanBuild, id: 'next', name: 'Next', startDate: '2026-12-07' };

describe('scheduled blocks', () => {
  it('seeds Titan Build and lists blocks newest accepted first', async () => {
    const { db } = openTestDatabase();
    await initializeDatabase(db);
    await addBlock(db, next);

    expect((await listBlocks(db)).map((block) => block.id)).toEqual(['next', 'titan-build']);

    await deleteBlock(db, 'next');
    expect((await listBlocks(db)).map((block) => block.id)).toEqual(['titan-build']);
  });

  it('saves shifted sessions with the block', async () => {
    const { db } = openTestDatabase();
    await initializeDatabase(db);
    await saveMoves(db, titanBuild, [{ from: '2026-11-30', to: '2026-12-01' }]);

    expect((await listBlocks(db))[0].moves).toEqual([{ from: '2026-11-30', to: '2026-12-01' }]);
  });

  it('moves logged sets with the session and marks the old rows deleted', async () => {
    const { db } = openTestDatabase();
    await initializeDatabase(db);
    const moves = [{ from: '2026-11-30', to: '2026-12-01' }];
    await insertSet(db, { date: '2026-11-30', exercise: 'Cable fly', setIndex: 1, weightKg: 65, reps: 13 });
    await insertSet(db, { date: '2026-12-03', exercise: 'Cable fly', setIndex: 1, weightKg: 65, reps: 12 });
    await saveMovesWithSets(db, titanBuild, moves, '2026-11-30', '2026-12-01');

    expect((await listBlocks(db))[0].moves).toEqual(moves);
    expect(await countTitanSetsOn(db, '2026-11-30')).toBe(0);
    expect(await countTitanSetsOn(db, '2026-12-01')).toBe(1);
    expect(await countTitanSetsOn(db, '2026-12-03')).toBe(1);
    const markers = await db.getAllAsync<{ entry_key: string }>("SELECT entry_key FROM deletions WHERE table_name = 'set_logs'");
    expect(markers.map((marker) => JSON.parse(marker.entry_key)[0])).toEqual(['2026-11-30']);
  });

  it('keeps every block when a version 2 database migrates', async () => {
    const { db, sqlite } = openTestDatabase();
    await initializeDatabase(db);
    // Rewind to schema 2, where one block replaced the other through the `active` flag.
    sqlite.exec(`
      DROP TABLE blocks;
      DROP TABLE sync_runs;
      DROP TABLE daily_steps;
      DROP TABLE deletions;
      DROP TABLE site_state;
      DROP TABLE garmin_sent;
      DROP TRIGGER away_deleted;
      DROP TRIGGER set_logs_deleted;
      DROP TRIGGER away_added;
      DROP TRIGGER set_logs_added;
      CREATE TABLE blocks (id TEXT PRIMARY KEY NOT NULL, definition TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0);
      CREATE UNIQUE INDEX blocks_one_active ON blocks (active) WHERE active = 1;
      PRAGMA user_version = 2;
    `);
    sqlite.prepare('INSERT INTO blocks (id, definition, active) VALUES (?, ?, 0)').run(titanBuild.id, JSON.stringify(titanBuild));
    sqlite.prepare('INSERT INTO blocks (id, definition, active) VALUES (?, ?, 1)').run(next.id, JSON.stringify(next));

    await initializeDatabase(db);
    // A second block no longer clashes with a one-active rule.
    await addBlock(db, { ...next, id: 'third' });

    expect((await listBlocks(db)).map((block) => block.id)).toEqual(['third', 'next', 'titan-build']);
  });
});
