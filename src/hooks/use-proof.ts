import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';

import { proofByDate, type DayProof } from '@/data/attendance';
import { listEvidenceKindsBetween, listSetCountsBetween } from '@/data/db';
import type { LocalDate } from '@/data/types';
import { onSynced } from '@/hooks/use-sync';

type ProofByRange = Map<string, Map<LocalDate, DayProof>>;

/**
 * Logged sets and synced evidence for a date range, grouped by day. Reloads on focus and after
 * any sync. Returns `undefined` until the current range has loaded, so past days never show as
 * missed just because their proof hasn't arrived yet. Results are kept per range, so a slow load
 * for a week the user has already left can't overwrite the week on screen.
 */
export const useProof = (from: LocalDate | undefined, to: LocalDate | undefined) => {
  const db = useSQLiteContext();
  const [byRange, setByRange] = useState<ProofByRange>(new Map());
  const range = `${from}:${to}`;

  const reload = useCallback(() => {
    if (!from || !to) return Promise.resolve();
    return Promise.all([listSetCountsBetween(db, from, to), listEvidenceKindsBetween(db, from, to)]).then(([sets, evidence]) =>
      setByRange((current) => new Map(current).set(range, proofByDate(sets, evidence))),
    );
  }, [db, from, to, range]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  useEffect(() => onSynced(() => reload()), [reload]);

  return { proof: byRange.get(range), reload };
};
