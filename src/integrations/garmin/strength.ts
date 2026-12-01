/**
 * Each Titan exercise as a Garmin category and exercise name, from Garmin's exercise list (the FIT
 * SDK's exercise categories), so a session sent to Garmin Connect shows the right names. A null
 * name sends the category alone. Garmin has no Pallof press or machine chest press, so those take
 * the nearest entries.
 */
export const garminExercises: Record<string, { category: string; name: string | null }> = {
  'Incline dumbbell press': { category: 'BENCH_PRESS', name: 'INCLINE_DUMBBELL_BENCH_PRESS' },
  'Flat chest press': { category: 'BENCH_PRESS', name: null },
  'Cable fly': { category: 'FLYE', name: 'CABLE_CROSSOVER' },
  'Low-to-high cable fly': { category: 'FLYE', name: 'CABLE_CROSSOVER' },
  'Overhead cable triceps extension': { category: 'TRICEPS_EXTENSION', name: 'CABLE_OVERHEAD_TRICEPS_EXTENSION' },
  'Overhead triceps extension': { category: 'TRICEPS_EXTENSION', name: 'OVERHEAD_DUMBBELL_TRICEPS_EXTENSION' },
  'Cable pushdown': { category: 'TRICEPS_EXTENSION', name: 'TRICEPS_PRESSDOWN' },
  'Single-arm cable triceps pushdown': { category: 'TRICEPS_EXTENSION', name: 'TRICEPS_PRESSDOWN' },
  'Leg press': { category: 'SQUAT', name: 'LEG_PRESS' },
  'Seated leg curl': { category: 'LEG_CURL', name: 'LEG_CURL' },
  'Hip thrust': { category: 'HIP_RAISE', name: 'BARBELL_HIP_THRUST_WITH_BENCH' },
  'Calf raise': { category: 'CALF_RAISE', name: 'STANDING_CALF_RAISE' },
  'Pallof press': { category: 'CORE', name: 'CABLE_CORE_PRESS' },
  'Dead bug': { category: 'HIP_STABILITY', name: 'DEAD_BUG' },
  'Chest-supported row': { category: 'ROW', name: 'CHEST_SUPPORTED_DUMBBELL_ROW' },
  'Lat pulldown': { category: 'PULL_UP', name: 'LAT_PULLDOWN' },
  'Supinating incline dumbbell curl': { category: 'CURL', name: 'INCLINE_DUMBBELL_BICEPS_CURL' },
  'D-handle cable curl': { category: 'CURL', name: 'CABLE_BICEPS_CURL' },
  'Rear delt fly': { category: 'LATERAL_RAISE', name: 'BENT_OVER_LATERAL_RAISE' },
  'Side plank': { category: 'PLANK', name: 'SIDE_PLANK' },
  'Preacher curl': { category: 'CURL', name: 'EZ_BAR_PREACHER_CURL' },
  'Hammer curl': { category: 'CURL', name: 'DUMBBELL_HAMMER_CURL' },
  'Lateral raise': { category: 'LATERAL_RAISE', name: 'DUMBBELL_LATERAL_RAISE' },
};

/** Garmin names that come back from sessions Titan sent, read as the Titan exercise sent. The first Titan name wins. */
const sentNames = Object.entries(garminExercises).reduce<Record<string, string>>((names, [titan, { name }]) => {
  if (name && !(name in names)) names[name] = titan;
  return names;
}, {});

/**
 * Garmin's strength exercise names, from the FIT SDK exercise categories, mapped to Titan's.
 * Exact names are checked first, then the category. Anything else is imported under a readable
 * form of Garmin's name, so it still counts toward recap volume.
 */
const byName: Record<string, string> = {
  ...sentNames,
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
