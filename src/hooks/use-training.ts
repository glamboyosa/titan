import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { getActiveBlock, listAway } from '@/data/db';
import { toLocalDate } from '@/data/schedule';
import type { Away, Block, LocalDate } from '@/data/types';

type Training = { block: Block | null; away: Away[]; today: LocalDate };

/**
 * The active block and away dates. Reloads when the screen regains focus and when the app
 * returns from the background, which also moves "today" forward after midnight.
 */
export const useTraining = () => {
  const db = useSQLiteContext();
  const [training, setTraining] = useState<Training | null>(null);

  const reload = useCallback(async () => {
    const [block, away] = await Promise.all([getActiveBlock(db), listAway(db)]);
    setTraining({ block, away, today: toLocalDate(new Date()) });
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload();
    });
    return () => subscription.remove();
  }, [reload]);

  return { training, reload };
};
