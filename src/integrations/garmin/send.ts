import type { SQLiteDatabase } from 'expo-sqlite';

import { sessionDone } from '@/data/attendance';
import { listAway, listBlocks, listDaysMissingFromGarmin, listTitanSetTimesOn, markSentToGarmin } from '@/data/db';
import { blockOn, daysBetween, dayPlan } from '@/data/schedule';
import type { LocalDate } from '@/data/types';
import { buildCatalog } from '@/data/volume';
import { uploadActivityFile } from '@/integrations/garmin';
import { strengthActivityFit } from '@/integrations/garmin/fit';
import { logSync } from '@/integrations/sync-log';
import { toLocalDateString } from '@/integrations/types';

/**
 * Moves a session's tick-off times onto its day, keeping their clock times. A session can be
 * logged on a later day, and Garmin files an activity by its start time. Every set moves by the
 * first set's shift, so a session that runs past midnight keeps its order.
 */
const onDay = <T extends { completedAt: string }>(sets: T[], date: LocalDate): T[] => {
  if (sets.length === 0) return sets;
  const shift = daysBetween(toLocalDateString(new Date(sets[0].completedAt)), date);
  if (shift === 0) return sets;
  return sets.map((set) => {
    const at = new Date(set.completedAt);
    at.setDate(at.getDate() + shift);
    return { ...set, completedAt: at.toISOString() };
  });
};

/** Local midnight at the start of a day. */
const startOf = (date: LocalDate) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
};

/**
 * Sends each Titan session that Garmin Connect lacks as a strength activity with its sets, and
 * records the day so it isn't sent again. Run it after a sync, so sessions the watch recorded are
 * known. Today's session waits until every planned set is logged, so a session half done isn't
 * sent without the rest. Returns the days sent.
 */
export const sendSessionsToGarmin = async (db: SQLiteDatabase, now = new Date()) => {
  const today = toLocalDateString(now);
  const [missing, blocks, away] = await Promise.all([listDaysMissingFromGarmin(db), listBlocks(db), listAway(db)]);
  const catalog = buildCatalog(blocks);
  const sent: LocalDate[] = [];
  for (const day of missing) {
    const sets = await listTitanSetTimesOn(db, day);
    const block = blockOn(blocks, day);
    const plan = block && dayPlan(block, day, away);
    if (day === today && plan?.kind === 'session' && !sessionDone(plan, sets.length)) continue;
    const bytes = strengthActivityFit(
      onDay(sets, day).map((set) => ({ ...set, holdSeconds: catalog.get(set.exercise)?.measure === 'seconds' })),
      startOf(day),
    );
    await uploadActivityFile(bytes, `titan-${day}.fit`);
    await markSentToGarmin(db, day);
    sent.push(day);
    logSync('garmin', `sent the ${day} session, ${sets.length} sets`);
  }
  return sent;
};
