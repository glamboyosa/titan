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
