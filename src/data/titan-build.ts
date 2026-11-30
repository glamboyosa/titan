import type { Block, ExerciseTemplate } from '@/data/types';

// The plan allows 90–120 s on compounds and 60–90 s on isolation work; both start at the top of the range.
const compound = 120;
const isolation = 90;

const lift = (
  name: string,
  muscleGroup: string,
  loading: ExerciseTemplate['loading'],
  sets: number,
  [repMin, repMax]: [number, number],
  restSec: number,
  measure: ExerciseTemplate['measure'] = 'reps',
): ExerciseTemplate => ({ name, muscleGroup, loading, sets, repMin, repMax, measure, restSec });

/** The seed block: an 8-week, 4-day split with double progression. */
export const titanBuild: Block = {
  id: 'titan-build',
  name: 'Titan Build',
  startDate: '2026-11-16',
  weeks: 8,
  phases: [
    { fromWeek: 1, toWeek: 1, rirMin: 2, rirMax: 3, deload: false, note: 'Establish starting weights and technique' },
    { fromWeek: 2, toWeek: 2, rirMin: 2, rirMax: 3, deload: false, note: 'Add clean reps at the same weight' },
    { fromWeek: 3, toWeek: 6, rirMin: 1, rirMax: 3, deload: false, note: 'Add weight once every set hits the top of the range' },
    { fromWeek: 7, toWeek: 7, rirMin: 1, rirMax: 2, deload: false, note: 'Controlled rep or load bests, no forced reps' },
    { fromWeek: 8, toWeek: 8, rirMin: 3, rirMax: 4, deload: true, note: 'Review against week 1 and cut working sets' },
  ],
  sessions: [
    {
      weekday: 1,
      title: 'Chest + Triceps',
      exercises: [
        lift('Incline dumbbell press', 'chest', 'pair', 3, [6, 10], compound),
        lift('Flat chest press', 'chest', 'single', 3, [8, 12], compound),
        lift('Cable fly', 'chest', 'pair', 2, [12, 15], isolation),
        lift('Overhead cable triceps extension', 'triceps', 'single', 3, [10, 15], isolation),
        lift('Cable pushdown', 'triceps', 'single', 2, [10, 15], isolation),
      ],
    },
    {
      weekday: 2,
      title: 'Lower + Core',
      exercises: [
        lift('Leg press', 'quads', 'single', 3, [8, 12], compound),
        lift('Seated leg curl', 'hamstrings', 'single', 3, [10, 15], isolation),
        lift('Hip thrust', 'glutes', 'single', 2, [8, 12], compound),
        lift('Calf raise', 'calves', 'single', 3, [12, 20], isolation),
        lift('Pallof press', 'core', 'unilateral', 2, [10, 12], isolation),
        lift('Dead bug', 'core', 'unilateral', 2, [8, 10], isolation),
      ],
    },
    {
      weekday: 4,
      title: 'Back + Biceps',
      exercises: [
        lift('Chest-supported row', 'back', 'single', 3, [8, 12], compound),
        lift('Lat pulldown', 'back', 'single', 3, [8, 12], compound),
        lift('Supinating incline dumbbell curl', 'biceps', 'pair', 3, [8, 12], isolation),
        lift('D-handle cable curl', 'biceps', 'unilateral', 3, [10, 15], isolation),
        lift('Rear delt fly', 'rear delts', 'pair', 2, [12, 20], isolation),
        lift('Side plank', 'core', 'unilateral', 2, [20, 40], isolation, 'seconds'),
      ],
    },
    {
      weekday: 5,
      title: 'Chest + Arms + Delts',
      exercises: [
        lift('Flat chest press', 'chest', 'single', 3, [8, 12], compound),
        lift('Low-to-high cable fly', 'chest', 'pair', 2, [12, 15], isolation),
        lift('Preacher curl', 'biceps', 'single', 3, [8, 12], isolation),
        lift('Single-arm cable triceps pushdown', 'triceps', 'unilateral', 3, [10, 15], isolation),
        lift('Hammer curl', 'biceps', 'pair', 2, [10, 15], isolation),
        lift('Lateral raise', 'side delts', 'pair', 3, [12, 20], isolation),
        lift('Overhead triceps extension', 'triceps', 'single', 2, [12, 15], isolation),
      ],
    },
  ],
  runTargets: [
    { type: 'long', minMinutes: 35, maxMinutes: 45 },
    { type: 'speed', minMinutes: 15, maxMinutes: 25 },
    { type: 'easy', minMinutes: 15, maxMinutes: 25 },
  ],
};
