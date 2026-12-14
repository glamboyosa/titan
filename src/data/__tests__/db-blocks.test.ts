import { describe, expect, it } from '@jest/globals';

import { addBlock, deleteBlock, initializeDatabase, listBlocks, saveMoves } from '@/data/db';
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
