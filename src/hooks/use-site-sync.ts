import { addDatabaseChangeListener, useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { notifyHistoryChanged, syncSettled } from '@/hooks/use-sync';
import { syncWithSite } from '@/integrations/site';
import { logSync } from '@/integrations/sync-log';

const historyTables = new Set(['blocks', 'away', 'set_logs', 'evidence']);
// Logging a set writes once; a sync writes many rows at once. One upload covers them all.
const settleMs = 3000;

let running = false;
let again = false;

/**
 * Runs one site sync at a time. A request while one runs queues one more run after it, so the
 * last upload always carries the newest history and an older upload never lands after it.
 * Resolves with the last run's error message, null after a clean run, or undefined when queued.
 */
export const requestSiteSync = async (run: () => Promise<boolean | null>) => {
  if (running) {
    again = true;
    return undefined;
  }
  running = true;
  let lastError: string | null = null;
  try {
    do {
      again = false;
      lastError = null;
      // An activity sync writes in a transaction that the merge's exclusive one would block.
      await syncSettled();
      try {
        if (await run()) notifyHistoryChanged();
      } catch (error) {
        // A failed upload leaves the last published copy on the site; the next change, open or
        // return to the app tries again with a fresh snapshot.
        lastError = error instanceof Error ? error.message : String(error);
        logSync('site', `failed: ${lastError}`);
      }
    } while (again);
  } finally {
    running = false;
  }
  return lastError;
};

/** Keeps the website's copy current: on open, on return to the app, and after any history change. */
export const useSiteSync = () => {
  const db = useSQLiteContext();

  useEffect(() => {
    const sync = () => requestSiteSync(() => syncWithSite(db));
    let timer: ReturnType<typeof setTimeout> | undefined;
    sync();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    const changes = addDatabaseChangeListener((event) => {
      if (!historyTables.has(event.tableName)) return;
      clearTimeout(timer);
      timer = setTimeout(sync, settleMs);
    });
    return () => {
      clearTimeout(timer);
      appState.remove();
      changes.remove();
    };
  }, [db]);
};
