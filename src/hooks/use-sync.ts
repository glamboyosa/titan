import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';

import { syncActivities } from '@/integrations/sync';
import type { ActivitySource } from '@/integrations/types';

// One sync at a time for the whole app: opening the app, Today and Plan can all ask at once.
let inFlight: Promise<ActivitySource[]> | null = null;

/** Syncs every connected source and keeps the list of sources whose sync failed. */
export const useSync = () => {
  const db = useSQLiteContext();
  const [failed, setFailed] = useState<ActivitySource[]>([]);

  const sync = useCallback(() => {
    inFlight ??= syncActivities(db)
      .then((result) => result.failed)
      .finally(() => {
        inFlight = null;
      });
    return inFlight.then((result) => {
      setFailed(result);
      return result;
    });
  }, [db]);

  return { sync, failed };
};
