import type { SQLiteDatabase } from 'expo-sqlite';

import { getSyncedOn, listRecentShortRuns, setSyncedOn, upsertEvidence } from '@/data/db';
import { classifyRun, longRunMinutes, paceOf } from '@/data/runs';
import { addDays, startOfWeek } from '@/data/schedule';
import type { Evidence, EvidenceKind, LocalDate } from '@/data/types';
import * as garmin from '@/integrations/garmin';
import * as gymmaster from '@/integrations/gymmaster';
import * as strava from '@/integrations/strava';
import { toLocalDateString, type ActivityKind, type ActivitySource, type ExternalActivity } from '@/integrations/types';

const clients: Record<
  ActivitySource,
  { isConnected: () => Promise<boolean>; fetchSince: (since: Date) => Promise<ExternalActivity[]> }
> = {
  garmin: { isConnected: garmin.isGarminConnected, fetchSince: garmin.fetchSince },
  strava: { isConnected: strava.isStravaConnected, fetchSince: strava.fetchSince },
  gymmaster: { isConnected: gymmaster.isGymMasterConnected, fetchSince: gymmaster.fetchSince },
};

// The first sync reaches back far enough to give run classification a pace history.
const firstSyncDays = 28;
const paceHistorySize = 20;

// Walks, rides and other activities are not training evidence.
const evidenceKinds: Partial<Record<ActivityKind, EvidenceKind>> = { run: 'run', strength: 'strength', visit: 'visit' };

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
  };
};

const localMidnight = (date: LocalDate) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
};

/**
 * Pulls new activities from every connected source into `evidence`. The sources filter by start
 * time, not upload time, so each one restarts at the start of this week, or a day before its last
 * sync if that is earlier: a run the watch uploads days later still lands in the week it counts
 * for. Upserts make the overlap harmless. A failing source keeps its old sync date and is
 * reported in `failed`, and the others still sync.
 */
export const syncActivities = async (db: SQLiteDatabase, now = new Date()) => {
  const today = toLocalDateString(now);
  const sources = Object.keys(clients) as ActivitySource[];

  const results = await Promise.allSettled(
    sources.map(async (source) => {
      const client = clients[source];
      if (!(await client.isConnected())) return null;
      const syncedOn = await getSyncedOn(db, source);
      const weekStart = startOfWeek(today);
      const sinceLastSync = syncedOn && addDays(syncedOn, -1);
      const since = !sinceLastSync
        ? addDays(today, -firstSyncDays)
        : sinceLastSync < weekStart
          ? sinceLastSync
          : weekStart;
      return { source, activities: await client.fetchSince(localMidnight(since)) };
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
    .toSorted((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, paceHistorySize);
  for (const run of pulledRuns) {
    const pace = paceOf({ durationMin: run.durationMin ?? null, distanceKm: run.distanceKm ?? null });
    if (pace !== null) history.set(`${run.source}:${run.externalId}`, pace);
  }
  const recentPaces = [...history.values()];

  await db.withTransactionAsync(async () => {
    for (const activity of activities) {
      const evidence = toEvidence(activity, recentPaces);
      if (evidence) await upsertEvidence(db, evidence);
    }
    for (const { source } of pulled) await setSyncedOn(db, source, today);
  });

  return { failed };
};
