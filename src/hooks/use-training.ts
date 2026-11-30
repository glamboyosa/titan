import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { listAway, listBlocks } from '@/data/db';
import { blockOn, currentBlock, toLocalDate } from '@/data/schedule';
import type { Away, Block, LocalDate } from '@/data/types';

type Training = {
  /** The block that frames today; see `currentBlock`. */
  block: Block | null;
  /** Blocks that haven't started yet and will plan their start day, soonest first. */
  upcoming: Block[];
  /** The block that plans a date, falling back to today's block outside every block. */
  blockFor: (date: LocalDate) => Block | null;
  away: Away[];
  today: LocalDate;
};

/**
 * The scheduled blocks and away dates. Reloads when the screen regains focus and when the app
 * returns from the background, which also moves "today" forward after midnight.
 */
export const useTraining = () => {
  const db = useSQLiteContext();
  const [training, setTraining] = useState<Training | null>(null);
  // Kept between reloads so screens keyed on a block (an open session's draft weight) don't
  // reset every time the app comes back to the foreground.
  const blocks = useRef<Block[]>([]);

  const reload = useCallback(async () => {
    const [loaded, away] = await Promise.all([listBlocks(db), listAway(db)]);
    if (JSON.stringify(blocks.current) !== JSON.stringify(loaded)) blocks.current = loaded;
    const kept = blocks.current;
    const today = toLocalDate(new Date());
    const block = currentBlock(kept, today);
    setTraining({
      block,
      upcoming: kept
        // A block that loses its own start day to a later accept never takes over.
        .filter((entry) => entry.startDate > today && blockOn(kept, entry.startDate) === entry)
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
      blockFor: (date) => blockOn(kept, date) ?? block,
      away,
      today,
    });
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
