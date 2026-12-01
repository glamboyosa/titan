import type { SQLiteDatabase } from 'expo-sqlite';

import {
  getSyncedOn,
  latestStepsDate,
  listRecentShortRuns,
  recordSyncFailure,
  recordSyncSuccess,
  setSyncedOn,
  upsertEvidence,
  upsertSteps,
} from '@/data/db';
import { classifyRun, longRunMinutes, paceOf } from '@/data/runs';
import { addDays, startOfWeek } from '@/data/schedule';
import type { DailySteps, Evidence, EvidenceKind, LocalDate } from '@/data/types';
import * as garmin from '@/integrations/garmin';
import * as gymmaster from '@/integrations/gymmaster';
import * as strava from '@/integrations/strava';
import { logSync } from '@/integrations/sync-log';
import { toLocalDateString, type ActivityKind, type ActivitySource, type ExternalActivity } from '@/integrations/types';

const clients: Record<
  ActivitySource,
  { isConnected: () => Promise<boolean>; fetchSince: (since: Date) => Promise<ExternalActivity[]> }
> = {
  garmin: { isConnected: garmin.isGarminConnected, fetchSince: garmin.fetchSince },
  strava: { isConnected: strava.isStravaConnected, fetchSince: strava.fetchSince },
  gymmaster: { isConnected: gymmaster.isGymMasterConnected, fetchSince: gymmaster.fetchSince },
};

/**
 * Where a source's first sync starts: before any watch or gym history an account is likely to
 * hold, so past visits and activities count toward the recap and run pace history.
 */
export const historyStart = new Date(2015, 0, 1);
// Steps come a month per request, so their first pull reaches back a year rather than to 2015.
const stepsHistoryDays = 365;
const paceHistorySize = 20;

// Walks are kept for the day's marks and recap but never count as training. Rides and other
// activities are left out.
const evidenceKinds: Partial<Record<ActivityKind, EvidenceKind>> = { run: 'run', strength: 'strength', walk: 'walk', visit: 'visit' };

/** Turns one synced activity into an evidence row, classifying runs, or null if it isn't evidence. */
export const toEvidence = (activity: ExternalActivity, recentPaces: number[]): Evidence | null => {
  const kind = evidenceKinds[activity.kind];
  if (!kind) return null;
  const durationMin = activity.durationMin ?? null;
  const distanceKm = activity.distanceKm ?? null;
  return {
    date: activity.startedAt.slice(0, 10),
    source: activity.source,
    kind,
    runType: kind === 'run' ? classifyRun({ durationMin, distanceKm }, recentPaces) : null,
    externalId: activity.externalId,
    durationMin,
    distanceKm,
    steps: activity.steps ?? null,
  };
};

const localMidnight = (date: LocalDate) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Garmin's daily steps, from the day before the latest stored count (it may have grown since), so
 * days missed while steps failed are fetched once they work again. The first pull, and any after a
 * gap longer than that, reach back a year. Steps aren't training evidence, so a failure here is
 * logged and the activities pulled alongside still count.
 */
const pullSteps = async (db: SQLiteDatabase, today: LocalDate): Promise<DailySteps[]> => {
  const yearAgo = addDays(today, -stepsHistoryDays);
  const latest = await latestStepsDate(db);
  const from = latest && addDays(latest, -1) > yearAgo ? addDays(latest, -1) : yearAgo;
  try {
    return await garmin.fetchSteps(localMidnight(from));
  } catch (error) {
    logSync('garmin', `steps failed: ${errorMessage(error)}`);
    return [];
  }
};

/**
 * Pulls new activities from every connected source into `evidence`. A source's first sync pulls
 * its whole history. Later ones filter by start time, not upload time, so each restarts at the
 * start of this week, or a day before its last sync if that is earlier: a run the watch uploads
 * days later still lands in the week it counts for. Upserts make the overlap harmless. A failing
 * source keeps its old sync date, so the next sync covers the same days again; it is reported in
 * `failed` and recorded with its error, and the others still sync.
 */
export const syncActivities = async (db: SQLiteDatabase, now = new Date()) => {
  const today = toLocalDateString(now);
  const sources = Object.keys(clients) as ActivitySource[];

  const results = await Promise.allSettled(
    sources.map(async (source) => {
      try {
        const client = clients[source];
        if (!(await client.isConnected())) return null;
        const syncedOn = await getSyncedOn(db, source);
        const weekStart = startOfWeek(today);
        const sinceLastSync = syncedOn && addDays(syncedOn, -1);
        const since = !sinceLastSync
          ? historyStart
          : localMidnight(sinceLastSync < weekStart ? sinceLastSync : weekStart);
        logSync(source, `start, since ${toLocalDateString(since)}`);
        const activities = await client.fetchSince(since);
        logSync(source, `fetched ${activities.length} activities`);
        const steps = source === 'garmin' ? await pullSteps(db, today) : [];
        return { source, activities, steps };
      } catch (error) {
        logSync(source, `failed: ${errorMessage(error)}`);
        await recordSyncFailure(db, source, now.toISOString(), errorMessage(error));
        throw error;
      }
    }),
  );

  const failed = sources.filter((_, index) => results[index].status === 'rejected');
  const pulled = results.flatMap((result) => (result.status === 'fulfilled' && result.value ? [result.value] : []));
  const activities = pulled.flatMap((result) => result.activities);

  // Pace history merges stored runs with this pull, so a first sync can classify against itself.
  // Only short runs count: long runs go at an easy pace and would drag the median slower.
  const history = new Map<string, number>();
  for (const run of await listRecentShortRuns(db, longRunMinutes, paceHistorySize)) {
    const pace = paceOf(run);
    if (pace !== null) history.set(`${run.source}:${run.externalId}`, pace);
  }
  const pulledRuns = activities
    .filter((activity) => activity.kind === 'run' && (activity.durationMin ?? 0) < longRunMinutes)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, paceHistorySize);
  for (const run of pulledRuns) {
    const pace = paceOf({ durationMin: run.durationMin ?? null, distanceKm: run.distanceKm ?? null });
    if (pace !== null) history.set(`${run.source}:${run.externalId}`, pace);
  }
  const recentPaces = [...history.values()];

  await db.withTransactionAsync(async () => {
    for (const { source, activities: pulledActivities, steps } of pulled) {
      for (const day of steps) await upsertSteps(db, day);
      let imported = 0;
      for (const activity of pulledActivities) {
        const evidence = toEvidence(activity, recentPaces);
        if (!evidence) continue;
        await upsertEvidence(db, evidence);
        imported += 1;
      }
      await setSyncedOn(db, source, today);
      await recordSyncSuccess(db, source, now.toISOString(), imported);
      logSync(source, `imported ${imported} items`);
    }
  });

  return { failed };
};
