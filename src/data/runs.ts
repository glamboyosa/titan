import type { RunTarget, RunType } from '@/data/types';

/**
 * Which of the week's run targets are still open. Every run counts towards the weekly total; a
 * typed run closes its own target first, and any other run (untyped, or a type already done)
 * closes the last open target. Extra runs beyond the targets change nothing.
 */
export const runsLeft = (targets: RunTarget[], runs: { runType: RunType | null }[]) => {
  const open = [...targets];
  let unmatched = 0;
  for (const run of runs) {
    const index = open.findIndex((target) => target.type === run.runType);
    if (index === -1) unmatched += 1;
    else open.splice(index, 1);
  }
  return open.slice(0, Math.max(0, open.length - unmatched));
};

export const longRunMinutes = 30;
// A median of one or two runs is noise, so pace only decides once there is a little history.
const minPaceHistory = 3;

/** Minutes per kilometre, or null when the run has no usable duration or distance. */
export const paceOf = (run: { durationMin: number | null; distanceKm: number | null }) =>
  run.durationMin && run.distanceKm ? run.durationMin / run.distanceKm : null;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/**
 * Guesses a synced run's type. 30 minutes or more is a long run. A shorter run faster than the
 * median of `recentPaces` (min/km) is a speed run, otherwise easy. Speed and easy share the same
 * duration range, so without a pace or enough history a short run counts as easy. A run with no
 * duration stays untyped.
 */
export const classifyRun = (
  run: { durationMin: number | null; distanceKm: number | null },
  recentPaces: number[],
): RunType | null => {
  if (!run.durationMin) return null;
  if (run.durationMin >= longRunMinutes) return 'long';
  const pace = paceOf(run);
  if (pace === null || recentPaces.length < minPaceHistory) return 'easy';
  return pace < median(recentPaces) ? 'speed' : 'easy';
};
