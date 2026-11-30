import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';

import { proofByDate, type DayProof } from '@/data/attendance';
import { listEvidenceBetween, listSetsBetween } from '@/data/db';
import type { LocalDate } from '@/data/types';

/**
 * Logged sets and synced evidence for a date range, grouped by day. Reloads on focus; call
 * `reload` after a sync or a manual tick so the change shows without leaving the screen.
 */
export const useProof = (from: LocalDate | undefined, to: LocalDate | undefined) => {
  const db = useSQLiteContext();
  const [proof, setProof] = useState<Map<LocalDate, DayProof>>(new Map());

  const reload = useCallback(
    () =>
      from && to
        ? Promise.all([listSetsBetween(db, from, to), listEvidenceBetween(db, from, to)]).then(([sets, evidence]) =>
            setProof(proofByDate(sets, evidence)),
          )
        : Promise.resolve(),
    [db, from, to],
  );

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  return { proof, reload };
};
