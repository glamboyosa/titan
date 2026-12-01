import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  lastTrainedBefore,
  listBlocks,
  listDayEvidence,
  listDaySets,
  listEvidenceBetween,
  listRuns,
  listSetTotalsBetween,
  listSetsBetween,
  listStepsBetween,
  listWalksBetween,
  listTitanBestsBefore,
  type DaySet,
} from '@/data/db';
import { buildPeriodRecap, shiftPeriod, type Period, type PeriodRecap } from '@/data/periods';
import type { Away, Block, Evidence, LocalDate } from '@/data/types';
import { buildRecap, type Recap } from '@/data/volume';
import { onSynced } from '@/hooks/use-sync';

export type LoadedRecap = {
  key: string;
  blocks: Block[];
  recap: PeriodRecap;
  /** The day a day's volume is compared with: the last earlier day with sets. */
  comparedDay: LocalDate | null;
  /** Only for a day. */
  day: { sets: DaySet[]; evidence: Omit<Evidence, 'date'>[] } | null;
  /** The year-only numbers: best lifts, most-trained muscle and the week streak. */
  year: Recap | null;
};

const periodKey = (period: Period) => `${period.kind}:${period.start}`;

const load = async (db: ReturnType<typeof useSQLiteContext>, period: Period, today: LocalDate, away: Away[]): Promise<LoadedRecap> => {
  const { start, end } = period;
  const comparedDay = period.kind === 'day' ? await lastTrainedBefore(db, start) : null;
  const previous = period.kind === 'day' ? null : shiftPeriod(period, -1);
  const [blocks, totals, previousTotals, earlierBests, evidence, runs, steps, walks, day, yearSets] = await Promise.all([
    listBlocks(db),
    listSetTotalsBetween(db, start, end),
    previous ? listSetTotalsBetween(db, previous.start, previous.end) : comparedDay ? listSetTotalsBetween(db, comparedDay, comparedDay) : [],
    listTitanBestsBefore(db, start),
    listEvidenceBetween(db, start, end),
    listRuns(db, start, end),
    listStepsBetween(db, start, end),
    listWalksBetween(db, start, end),
    period.kind === 'day' ? Promise.all([listDaySets(db, start), listDayEvidence(db, start)]) : null,
    period.kind === 'year' ? listSetsBetween(db, start, end) : null,
  ]);
  return {
    key: periodKey(period),
    blocks,
    recap: buildPeriodRecap({ period, totals, previousTotals, earlierBests, evidence, runs, steps, walks, blocks, away }),
    comparedDay,
    day: day ? { sets: day[0], evidence: day[1] } : null,
    year: yearSets
      ? buildRecap({ year: start.slice(0, 4), today, sets: yearSets, evidence, runs, blocks, away })
      : null,
  };
};

/**
 * Everything the recap shows for one period. Reloads on focus and after any sync. Returns
 * `undefined` until the period on screen has loaded. Pass a memoized `period`: each new object reloads.
 */
export const usePeriodRecap = (period: Period | undefined, today: LocalDate | undefined, away: Away[] | undefined) => {
  const db = useSQLiteContext();
  const [loaded, setLoaded] = useState<LoadedRecap>();
  // Only the newest request lands, so neither another period's load nor an older load of this
  // one (a focus reload overtaken by a sync) can replace what's on screen.
  const latest = useRef(0);

  const reload = useCallback(() => {
    if (!period || !today || !away) return Promise.resolve();
    latest.current += 1;
    const request = latest.current;
    return load(db, period, today, away).then((next) => {
      if (latest.current === request) setLoaded(next);
    });
  }, [db, period, today, away]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  useEffect(() => onSynced(() => reload()), [reload]);

  return { recap: period && loaded?.key === periodKey(period) ? loaded : undefined, reload };
};
