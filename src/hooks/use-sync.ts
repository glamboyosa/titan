import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useSyncExternalStore } from 'react';

import { syncActivities } from '@/integrations/sync';
import type { ActivitySource } from '@/integrations/types';

// One sync at a time for the whole app, and one shared result, so every screen sees the same
// failures and reloads after any sync, whichever screen started it.
let inFlight: Promise<ActivitySource[]> | null = null;
let failed: ActivitySource[] = [];
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Calls `listener` after every finished sync or import. Returns the unsubscribe function. */
export const onSynced = subscribe;

/** Resolves once any running sync has finished, for writes that must not overlap one. */
export const syncSettled = async () => {
  if (inFlight) await inFlight;
};

/** Tells every screen the history changed outside a sync, such as after an import. */
export const notifyHistoryChanged = () => {
  for (const listener of listeners) listener();
};

export const useSync = () => {
  const db = useSQLiteContext();
  const failedSources = useSyncExternalStore(subscribe, () => failed);

  const sync = useCallback(() => {
    inFlight ??= syncActivities(db)
      .then((result) => result.failed)
      // A thrown sync (a database write failing) counts every source as failed rather than vanishing.
      .catch((): ActivitySource[] => ['strava', 'garmin', 'gymmaster'])
      .then((result) => {
        failed = result;
        notifyHistoryChanged();
        return result;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }, [db]);

  /** A sync that starts after any running one, so it sees logins stored since that one began. */
  const syncFresh = useCallback(async () => {
    await syncSettled();
    return sync();
  }, [sync]);

  return { sync, syncFresh, failed: failedSources };
};
