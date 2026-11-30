import type { SQLiteDatabase } from 'expo-sqlite';

import { replaceGarminSets, upsertEvidence } from '@/data/db';
import type { LocalDate } from '@/data/types';
import * as garmin from '@/integrations/garmin';
import { parseExerciseSets, type ImportedSet } from '@/integrations/garmin/strength';
import { historyStart, toEvidence } from '@/integrations/sync';

/**
 * Pulls every Garmin strength activity with its sets into `set_logs` as `source = 'garmin'`, and
 * each activity into `evidence`. Safe to run again: each day's Garmin sets are replaced, and days
 * logged in Titan are left alone. Returns the days and sets that went in. `onProgress` hears how
 * many strength activities have had their sets fetched, out of how many.
 */
export const importGarminStrength = async (
  db: SQLiteDatabase,
  onProgress?: (done: number, total: number) => void,
) => {
  const activities = (await garmin.fetchSince(historyStart)).filter((activity) => activity.kind === 'strength');
  onProgress?.(0, activities.length);

  // One request at a time: Garmin rate limits its API, and this runs once.
  const byDate = new Map<LocalDate, ImportedSet[]>();
  for (const [index, activity] of activities.entries()) {
    const sets = parseExerciseSets(await garmin.fetchExerciseSets(activity.externalId));
    const date = activity.startedAt.slice(0, 10);
    byDate.set(date, [...(byDate.get(date) ?? []), ...sets]);
    onProgress?.(index + 1, activities.length);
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
