import type { SQLiteDatabase } from 'expo-sqlite';

import { replaceGarminSets, upsertEvidence } from '@/data/db';
import type { LocalDate } from '@/data/types';
import * as garmin from '@/integrations/garmin';
import { parseExerciseSets, type ImportedSet } from '@/integrations/garmin/strength';
import { toEvidence } from '@/integrations/sync';

// Far enough back to cover any watch history the account holds.
const historyStart = new Date(2015, 0, 1);

/**
 * Pulls every Garmin strength activity with its sets into `set_logs` as `source = 'garmin'`, and
 * each activity into `evidence`. Safe to run again: each day's Garmin sets are replaced, and days
 * logged in Titan are left alone. Returns the days and sets that went in.
 */
export const importGarminStrength = async (db: SQLiteDatabase) => {
  const activities = (await garmin.fetchSince(historyStart)).filter((activity) => activity.kind === 'strength');

  // One request at a time: the Personal API is rate limited, and this runs once.
  const byDate = new Map<LocalDate, ImportedSet[]>();
  for (const activity of activities) {
    const sets = parseExerciseSets(await garmin.fetchExerciseSets(activity.externalId));
    const date = activity.startedAt.slice(0, 10);
    byDate.set(date, [...(byDate.get(date) ?? []), ...sets]);
  }

  let days = 0;
  let sets = 0;
  await db.withTransactionAsync(async () => {
    for (const activity of activities) {
      const evidence = toEvidence(activity, []);
      if (evidence) await upsertEvidence(db, evidence);
    }
    for (const [date, imported] of byDate) {
      const counts = new Map<string, number>();
      const numbered = [...imported]
        .sort((a, b) => a.startTime.localeCompare(b.startTime))
        .map((set) => {
          const setIndex = (counts.get(set.exercise) ?? 0) + 1;
          counts.set(set.exercise, setIndex);
          return { exercise: set.exercise, setIndex, weightKg: set.weightKg, reps: set.reps, completedAt: set.startTime };
        });
      const inserted = await replaceGarminSets(db, date, numbered);
      if (inserted > 0) days += 1;
      sets += inserted;
    }
  });
  return { days, sets };
};
