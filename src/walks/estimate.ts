/** How the user walks: steps a minute and minutes a mile, set in Settings. */
export type WalkingPace = { stepsPerMinute: number; minutesPerMile: number };

// About 100 steps a minute at 3 mph: a brisk walk.
export const defaultPace: WalkingPace = { stepsPerMinute: 100, minutesPerMile: 20 };

export const kmPerMile = 1.609344;

const positive = (value: unknown): value is number => typeof value === 'number' && value > 0;

/** Reads stored pace settings, falling back to the defaults for anything missing or malformed. */
export const parsePace = (raw: string | null): WalkingPace => {
  let stored: unknown = null;
  try {
    stored = raw === null ? null : JSON.parse(raw);
  } catch {
    return defaultPace;
  }
  if (typeof stored !== 'object' || stored === null) return defaultPace;
  const { stepsPerMinute, minutesPerMile } = stored as Record<string, unknown>;
  return {
    stepsPerMinute: positive(stepsPerMinute) ? stepsPerMinute : defaultPace.stepsPerMinute,
    minutesPerMile: positive(minutesPerMile) ? minutesPerMile : defaultPace.minutesPerMile,
  };
};

/** Steps and distance for a walk of `minutes` at the user's pace. */
export const estimateWalk = (minutes: number, pace: WalkingPace) => ({
  steps: Math.round(minutes * pace.stepsPerMinute),
  km: (minutes / pace.minutesPerMile) * kmPerMile,
});

/**
 * Calories for a walk, from the Compendium of Physical Activities: METs rise with speed, and
 * kcal = METs × body weight in kg × hours.
 */
export const walkCalories = (minutes: number, km: number, weightKg: number) => {
  const mph = km / kmPerMile / (minutes / 60);
  const mets = mph < 2.5 ? 2.8 : mph < 3.2 ? 3.5 : mph < 3.8 ? 4.3 : 5;
  return Math.round(mets * weightKg * (minutes / 60));
};
