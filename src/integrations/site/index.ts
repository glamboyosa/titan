import type { SQLiteDatabase } from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';

import { exportBackup, mergeBackup, parseBackup, rowText, type Backup } from '@/data/backup';
import { getSiteState, setPublishedSummary, setSyncedBackup } from '@/data/db';
import { toLocalDate } from '@/data/schedule';
import { buildSiteSummary } from '@/data/site-summary';
import { loadWrapped, toSiteWrapped } from '@/data/wrapped';
import { deleteItemAsync, getItemAsync, setItemAsync } from '@/integrations/secure-storage';
import { logSync } from '@/integrations/sync-log';

// The site is public, so its address can live in the code. The token comes from Settings, kept in
// SecureStore like the other logins, or else from the build. The owner chose to build it in for
// their own phones; it ships inside the app, so it only reaches Titan's two keys on the site.
const siteUrl = 'https://www.glamboyosa.xyz';
const tokenKey = 'site.token';
const builtInToken = process.env.EXPO_PUBLIC_TITAN_SYNC_TOKEN || null;
// Another phone can upload between this phone's read and write. Each retry merges its upload first.
const maxAttempts = 3;

const readToken = async () => (await getItemAsync(tokenKey)) ?? builtInToken;

/** Where the token comes from: saved in Settings, built into this app, or missing. */
export const siteTokenSource = async () => ((await getItemAsync(tokenKey)) ? 'saved' : builtInToken ? 'built-in' : null);
export const saveSiteToken = (token: string) => setItemAsync(tokenKey, token);
export const removeSiteToken = () => deleteItemAsync(tokenKey);

const request = (token: string, path: string, init: { method: string; body?: string } = { method: 'GET' }) =>
  fetch(`${siteUrl}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });

type Cell = string | number | null;
type PackedBackup = Omit<Backup, 'tables'> & { tables: Record<string, { columns: string[]; rows: Cell[][] }> };

/**
 * The shared copy lists each table's columns once and its rows as plain arrays, which roughly
 * halves years of synced activities. Row ids are left out: they differ between phones and the
 * merge never uses them, except a block's, which is its name.
 */
const pack = (backup: Backup): PackedBackup => ({
  ...backup,
  tables: Object.fromEntries(
    Object.entries(backup.tables).map(([table, rows]) => {
      const columns = Object.keys(rows[0] ?? {}).filter((name) => name !== 'id' || table === 'blocks');
      return [table, { columns, rows: rows.map((row) => columns.map((name) => row[name] ?? null)) }];
    }),
  ),
});

const unpack = (shared: PackedBackup): unknown => ({
  ...shared,
  tables: Object.fromEntries(
    Object.entries(shared.tables).map(([table, { columns, rows }]) => [
      table,
      rows.map((row) => Object.fromEntries(columns.map((name, index) => [name, row[index]]))),
    ]),
  ),
});

/** The history as comparable text, with rows sorted. See `rowText`. */
const historyText = (backup: Backup) =>
  JSON.stringify(
    Object.entries(backup.tables)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([table, rows]) => [
        table,
        rows.map((row) => rowText(table, row)).sort(),
      ]),
  );

/**
 * Shares this phone's history with the other phones through the website: reads the shared copy,
 * merges it here, and uploads the result if it differs. Each upload is a full snapshot, so a retry
 * replaces rather than adds. Returns whether the history on this phone changed.
 */
const shareHistory = async (db: SQLiteDatabase, token: string) => {
  const { syncedBackup } = await getSiteState(db);
  const base = syncedBackup ? parseBackup(syncedBackup) : undefined;
  let changed = false;

  for (let attempt = 1; ; attempt += 1) {
    const response = await request(token, '/api/titan/sync');
    if (!response.ok) throw new Error(`Site sync read failed with ${response.status}`);
    // GBS checked the packed shape on the way in; parseBackup checks every row once unpacked.
    const shared = (await response.json()) as { revision: number; backup: PackedBackup | null };
    let local = await exportBackup(db);
    const remote = shared.backup ? parseBackup(JSON.stringify(unpack(shared.backup))) : null;
    if (remote && historyText(remote) !== historyText(local)) {
      await mergeBackup(db, remote, base);
      const merged = await exportBackup(db);
      changed ||= historyText(merged) !== historyText(local);
      local = merged;
    }
    if (!remote || historyText(remote) !== historyText(local)) {
      const upload = await request(token, '/api/titan/sync', {
        method: 'PUT',
        body: JSON.stringify({ baseRevision: shared.revision, backup: pack(local) }),
      });
      logSync('site', `history upload ${upload.status}, attempt ${attempt}`);
      if (upload.status === 409 && attempt < maxAttempts) continue;
      if (!upload.ok) throw new Error(`Site sync upload failed with ${upload.status}`);
    }
    await setSyncedBackup(db, JSON.stringify(local));
    return changed;
  }
};

const publishSummary = async (db: SQLiteDatabase, token: string, now: Date) => {
  const summary = await buildSiteSummary(db, now, Intl.DateTimeFormat().resolvedOptions().timeZone);
  // Compared without its timestamp, so an unchanged summary isn't uploaded on every open.
  const content = JSON.stringify({ ...summary, generatedAt: undefined });
  if (content === (await getSiteState(db)).publishedSummary) return;
  const published = await request(token, '/api/titan/summary', { method: 'PUT', body: JSON.stringify(summary) });
  logSync('site', `summary upload ${published.status}`);
  if (!published.ok) throw new Error(`Summary upload failed with ${published.status}`);
  await setPublishedSummary(db, content);
};

// The last Wrapped the website accepted, without its timestamp. Kept outside the database so
// adding it didn't change the schema the phones share their history under.
const publishedWrappedKey = 'site.published-wrapped';

/** Publishes this year's Wrapped for the website's year-in-review page, when it has changed. */
const publishWrapped = async (db: SQLiteDatabase, token: string, now: Date) => {
  const today = toLocalDate(now);
  const wrapped = toSiteWrapped(await loadWrapped(db, today.slice(0, 4), today), now);
  const content = JSON.stringify({ ...wrapped, generatedAt: undefined });
  if (content === (await Storage.getItemAsync(publishedWrappedKey))) return;
  const published = await request(token, '/api/titan/wrapped', { method: 'PUT', body: JSON.stringify(wrapped) });
  logSync('site', `wrapped upload ${published.status}`);
  if (!published.ok) throw new Error(`Wrapped upload failed with ${published.status}`);
  await Storage.setItemAsync(publishedWrappedKey, content);
};

/**
 * Shares the history between phones, then publishes this year's Wrapped and the homepage summary.
 * Both go out even when sharing fails, so the website stays current. Returns whether the history on this
 * phone changed, or null when no token is set.
 */
export const syncWithSite = async (db: SQLiteDatabase, now = new Date()) => {
  const token = await readToken();
  if (!token) return null;
  // try/catch so the summary still goes out; the sharing error is reported after it.
  let sharingError: unknown = null;
  let changed = false;
  try {
    changed = await shareHistory(db, token);
  } catch (error) {
    sharingError = error;
  }
  // The Wrapped page is extra: a failed upload is logged and retried next sync, never reported as a
  // failed sync, so a merged history still reloads the screens.
  await publishWrapped(db, token, now).catch((error: unknown) =>
    logSync('site', `wrapped upload skipped: ${error instanceof Error ? error.message : String(error)}`),
  );
  await publishSummary(db, token, now);
  if (sharingError) throw sharingError;
  return changed;
};
