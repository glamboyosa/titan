/**
 * Garmin's strength exercise names, from the FIT SDK exercise categories, mapped to Titan's.
 * Exact names are checked first, then the category. Anything else is imported under a readable
 * form of Garmin's name, so it still counts toward recap volume.
 */
const byName: Record<string, string> = {
  INCLINE_DUMBBELL_BENCH_PRESS: 'Incline dumbbell press',
  CABLE_CROSSOVER: 'Cable fly',
  LEG_PRESS: 'Leg press',
  BARBELL_HIP_THRUST_ON_FLOOR: 'Hip thrust',
  BARBELL_HIP_THRUST_WITH_BENCH: 'Hip thrust',
  PALLOF_PRESS: 'Pallof press',
  DEAD_BUG: 'Dead bug',
  LAT_PULLDOWN: 'Lat pulldown',
  CHEST_SUPPORTED_DUMBBELL_ROW: 'Chest-supported row',
  INCLINE_DUMBBELL_BICEPS_CURL: 'Supinating incline dumbbell curl',
  SIDE_PLANK: 'Side plank',
  EZ_BAR_PREACHER_CURL: 'Preacher curl',
  DUMBBELL_HAMMER_CURL: 'Hammer curl',
  HAMMER_CURL: 'Hammer curl',
  TRICEPS_PRESSDOWN: 'Cable pushdown',
  OVERHEAD_TRICEPS_EXTENSION: 'Overhead triceps extension',
};

const byCategory: Record<string, string> = {
  CALF_RAISE: 'Calf raise',
  LATERAL_RAISE: 'Lateral raise',
};

/** "DUMBBELL_BENCH_PRESS" → "Dumbbell bench press". */
const readable = (garminName: string) => {
  const words = garminName.toLowerCase().split('_').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const titanExerciseName = (category: string, name: string | null) =>
  (name && byName[name]) ?? byCategory[category] ?? readable(name ?? category);

type GarminExercise = { category: string; name?: string | null; probability?: number | null };

type GarminSet = {
  setType: string;
  repetitionCount?: number | null;
  /** Grams. Null for bodyweight work. */
  weight?: number | null;
  startTime?: string | null;
  exercises?: GarminExercise[] | null;
};

export type ImportedSet = { exercise: string; weightKg: number; reps: number; startTime: string };

const isGarminSet = (value: unknown): value is GarminSet => {
  const set = value as GarminSet;
  return (
    typeof set?.setType === 'string' &&
    // GMT wall-clock time with no zone, e.g. 2025-03-03T18:02:10.0.
    (set.startTime == null || (typeof set.startTime === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(set.startTime))) &&
    (set.exercises == null ||
      (Array.isArray(set.exercises) && set.exercises.every((exercise) => typeof exercise?.category === 'string')))
  );
};

/**
 * Reads the working sets out of an activity's exercise-sets JSON. Rest periods, sets with no reps
 * and sets the watch couldn't name are dropped. When the watch offers several guesses for an
 * exercise, the most probable one wins. Weights are recorded as entered, per hand for dumbbells.
 */
export const parseExerciseSets = (json: unknown): ImportedSet[] => {
  // Activities recorded without rep tracking (a plain strength timer, a manual entry) have no sets.
  const sets = typeof json === 'object' && json !== null ? ((json as { exerciseSets?: unknown }).exerciseSets ?? []) : null;
  if (!Array.isArray(sets) || !sets.every(isGarminSet)) {
    throw new Error('Garmin exercise sets response has an unexpected shape');
  }
  return sets.flatMap((set) => {
    const [guess] = [...(set.exercises ?? [])].sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0));
    if (set.setType !== 'ACTIVE' || !guess || !set.startTime) return [];
    if (typeof set.repetitionCount !== 'number' || set.repetitionCount <= 0) return [];
    return [
      {
        exercise: titanExerciseName(guess.category, guess.name ?? null),
        weightKg: typeof set.weight === 'number' && set.weight > 0 ? Math.round(set.weight / 10) / 100 : 0,
        reps: set.repetitionCount,
        // Garmin gives GMT without a zone; stored as ISO UTC like sets logged in Titan.
        startTime: new Date(`${set.startTime}Z`).toISOString(),
      },
    ];
  });
};
