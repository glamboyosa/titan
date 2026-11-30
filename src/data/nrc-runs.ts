import type { RunTarget, RunType } from '@/data/types';

type GuidedRun = { id: string; type: RunType; minutes: number };

/**
 * Nike Run Club audio guided runs by NRC id and the length NRC lists for them. Easy holds easy,
 * recovery and plain runs; speed holds intervals, fartleks, tempo and hill runs. Race-countdown and
 * beginner series are left out.
 */
const guidedRuns: GuidedRun[] = [
  { id: '15_MINUTE_HEAD_STARTS', type: 'easy', minutes: 15 },
  { id: 'FIFTEEN_MINUTE_RUN', type: 'easy', minutes: 15 },
  { id: 'COMEBACK', type: 'easy', minutes: 15 },
  { id: 'THE_PERFECT_RUN', type: 'easy', minutes: 15 },
  { id: '1000_SECOND_RUN', type: 'easy', minutes: 16 },
  { id: 'RECALIBRATE_AND_RESET', type: 'easy', minutes: 20 },
  { id: 'TWENTY_MINUTE_RUN', type: 'easy', minutes: 20 },
  { id: 'BEST_RUN_EVER', type: 'easy', minutes: 20 },
  { id: 'RUN_WITH_DAPAAH', type: 'easy', minutes: 20 },
  { id: 'RUN_WITH_BIANCA', type: 'easy', minutes: 20 },
  { id: 'THE_PASSION_RUN', type: 'easy', minutes: 20 },
  { id: 'RUNNING_FOR_PURPOSE', type: 'easy', minutes: 20 },
  { id: 'BETRUE_EQUALITY', type: 'easy', minutes: 21 },
  { id: 'BEST_ADVICE_EVER', type: 'easy', minutes: 25 },
  { id: 'STRUGGLE_RUN', type: 'easy', minutes: 25 },
  { id: 'SUPER_EASY_EASY_RUN', type: 'easy', minutes: 25 },
  { id: 'STRESS_FREE_RUN_WITH_HS', type: 'easy', minutes: 25 },
  { id: '25_MINUTE_RUN', type: 'easy', minutes: 25 },
  { id: 'HOW_BAD_DO_YOU_WANT_IT', type: 'easy', minutes: 25 },
  { id: 'CELEBRATION_RUN', type: 'easy', minutes: 25 },
  { id: 'RUNNING_AND_YOGA', type: 'easy', minutes: 25 },

  { id: 'SEVEN_MINUTE_SPEED_RUN', type: 'speed', minutes: 16 },
  { id: 'TEN_MINUTE_TEMPO_RUN', type: 'speed', minutes: 16 },
  { id: 'ON_THE_MOVE', type: 'speed', minutes: 17 },
  { id: 'FIRST_FARTLEK_RUN', type: 'speed', minutes: 19 },
  { id: '30_ON_30_OFF', type: 'speed', minutes: 20 },
  { id: 'FLY_WITH_MONAS', type: 'speed', minutes: 20 },
  { id: 'RUNNER_UP', type: 'speed', minutes: 21 },
  { id: 'BRING_IT_DOWN', type: 'speed', minutes: 22 },
  { id: 'ONE_HARD_ONE_EASY', type: 'speed', minutes: 22 },
  { id: 'HOW_FARTLEK_CAN_YOU_GO', type: 'speed', minutes: 26 },
  { id: 'HILL_HILLIER_HILLIEST', type: 'speed', minutes: 27 },
  { id: 'IN_CONTROL', type: 'speed', minutes: 28 },
  { id: 'SNEAKY_SPEED', type: 'speed', minutes: 30 },

  { id: 'HOT_RUN', type: 'long', minutes: 35 },
  { id: 'FIRST_LONG_RUN', type: 'long', minutes: 35 },
  { id: 'JUST_ANOTHER_RUN', type: 'long', minutes: 35 },
  { id: 'RUNNING_FOR_MORE_JOY', type: 'long', minutes: 35 },
  { id: 'SUCKCESSFUL_RUN', type: 'long', minutes: 35 },
  { id: '40_MINUTE_HEAD_STARTS', type: 'long', minutes: 40 },
  { id: 'BESTS_OF_THE_YEAR', type: 'long', minutes: 40 },
  { id: 'HS_RUNNING_TOWARDS_YOUR_GOAL', type: 'long', minutes: 40 },
  { id: 'RUN_WITH_SANYA', type: 'long', minutes: 40 },
  { id: 'TODAYS_40_MINUTE_RUN', type: 'long', minutes: 40 },
  { id: 'COLD_RUN', type: 'long', minutes: 45 },
  { id: 'RUN_WITH_SHALANE', type: 'long', minutes: 45 },
  { id: 'THANK_YOU_RUN', type: 'long', minutes: 45 },
];

/**
 * A random guided run of the target's type and length. A target with no run in its range (an AI
 * block can set any range) gets the run of that type closest to it.
 */
export const pickGuidedRun = (target: RunTarget, random = Math.random) => {
  const ofType = guidedRuns.filter((run) => run.type === target.type);
  const fits = ofType.filter((run) => run.minutes >= target.minMinutes && run.minutes <= target.maxMinutes);
  if (fits.length > 0) return fits[Math.floor(random() * fits.length)];
  const gap = (run: GuidedRun) => Math.max(target.minMinutes - run.minutes, run.minutes - target.maxMinutes);
  return ofType.reduce((best, run) => (gap(run) < gap(best) ? run : best));
};

/** NRC's own share-link host; it hands the run's details page to the app, or the store without it. */
export const nrcRunUrl = (id: string) =>
  `https://nikerunclub.sng.link/A6sko/96h7?_dl=x-callback-url/audioguidedrun/details?id%3D${id}`;
