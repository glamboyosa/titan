import { Encoder, Profile } from '@garmin/fitsdk';

import { garminExercises } from '@/integrations/garmin/strength';

/** One Titan set as Garmin needs it. `completedAt` is when it was ticked off, as an ISO time. */
export type SentSet = { exercise: string; weightKg: number; reps: number; completedAt: string; holdSeconds: boolean };

// Titan only records when a set was ticked off, so a set of reps is taken to have started this long before.
const setSeconds = 45;

/** "TRICEPS_PRESSDOWN" → "tricepsPressdown", the FIT SDK's spelling. */
const camel = (name: string) => name.toLowerCase().replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());

/** The FIT category and exercise number for a Titan exercise, or an unnamed exercise when Garmin has no match. */
const fitExercise = (exercise: string): { category: string[]; categorySubtype?: number[] } => {
  const garmin = garminExercises[exercise];
  if (!garmin) return { category: ['unknown'] };
  const category = camel(garmin.category);
  if (!garmin.name) return { category: [category] };
  const names = (Profile.types as Record<string, Record<string, string>>)[`${category}ExerciseName`] ?? {};
  const number = Object.entries(names).find(([, name]) => name === camel(garmin.name!))?.[0];
  if (number === undefined) throw new Error(`Garmin has no ${garmin.name} in ${garmin.category}`);
  return { category: [category], categorySubtype: [Number(number)] };
};

/**
 * A FIT strength activity for one session: each set with its exercise, weight and reps, and rests
 * between them, which Garmin Connect shows as it would a watch's. A hold lasts its logged seconds
 * and sends no reps. A set never starts before the previous one ended, since sets ticked off
 * seconds apart can't each have taken their full length. Nothing starts before `notBefore`, the
 * session day's midnight, since Garmin files an activity on the day it starts.
 */
export const strengthActivityFit = (sets: SentSet[], notBefore: Date) => {
  if (sets.length === 0) throw new Error('A session needs at least one set');
  const ordered = [...sets].sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  const lengthMs = (set: SentSet) => (set.holdSeconds ? set.reps : setSeconds) * 1000;
  const firstEnd = new Date(ordered[0].completedAt).getTime();
  const start = new Date(Math.min(firstEnd, Math.max(firstEnd - lengthMs(ordered[0]), notBefore.getTime())));
  const M = Profile.MesgNum;
  const setMessages: [number, Record<string, unknown>][] = [];
  let previousEnd = start;
  for (const set of ordered) {
    const end = new Date(set.completedAt);
    const setStart = new Date(Math.max(end.getTime() - lengthMs(set), previousEnd.getTime()));
    if (setStart > previousEnd) {
      setMessages.push([
        M.SET,
        { timestamp: setStart, startTime: previousEnd, duration: (setStart.getTime() - previousEnd.getTime()) / 1000, setType: 'rest' },
      ]);
    }
    setMessages.push([
      M.SET,
      {
        timestamp: end,
        startTime: setStart,
        duration: (end.getTime() - setStart.getTime()) / 1000,
        ...(set.holdSeconds ? {} : { repetitions: set.reps }),
        weight: set.weightKg,
        setType: 'active',
        ...fitExercise(set.exercise),
      },
    ]);
    previousEnd = end;
  }
  const seconds = (previousEnd.getTime() - start.getTime()) / 1000;
  const activity = { sport: 'training', subSport: 'strengthTraining' };
  const encoder = new Encoder();
  const messages: [number, Record<string, unknown>][] = [
    [M.FILE_ID, { type: 'activity', manufacturer: 'development', product: 1, serialNumber: 1, timeCreated: start }],
    [M.EVENT, { timestamp: start, event: 'timer', eventType: 'start' }],
    ...setMessages.map(([number, message], index): [number, Record<string, unknown>] => [number, { ...message, messageIndex: index }]),
    [M.EVENT, { timestamp: previousEnd, event: 'timer', eventType: 'stopAll' }],
    [M.LAP, { timestamp: previousEnd, startTime: start, totalElapsedTime: seconds, totalTimerTime: seconds, ...activity }],
    [
      M.SESSION,
      { timestamp: previousEnd, startTime: start, totalElapsedTime: seconds, totalTimerTime: seconds, numLaps: 1, firstLapIndex: 0, ...activity },
    ],
    [M.ACTIVITY, { timestamp: previousEnd, totalTimerTime: seconds, numSessions: 1, type: 'manual', event: 'activity', eventType: 'stop' }],
  ];
  for (const [number, message] of messages) encoder.onMesg(number, message);
  return encoder.close();
};

export type SentWalk = { startedAt: string; minutes: number; km: number; steps: number; kcal: number | null };

/**
 * A FIT walk with its distance, steps and calories. FIT counts walking in strides of two steps.
 * With no calories, Garmin shows none rather than estimating them.
 */
export const walkActivityFit = ({ startedAt, minutes, km, steps, kcal }: SentWalk) => {
  const M = Profile.MesgNum;
  const start = new Date(startedAt);
  const end = new Date(start.getTime() + minutes * 60000);
  const seconds = minutes * 60;
  const metres = km * 1000;
  const totals = {
    startTime: start,
    totalElapsedTime: seconds,
    totalTimerTime: seconds,
    totalDistance: metres,
    totalCycles: Math.round(steps / 2),
    ...(kcal === null ? {} : { totalCalories: kcal }),
    sport: 'walking',
    subSport: 'generic',
  };
  const encoder = new Encoder();
  const messages: [number, Record<string, unknown>][] = [
    [M.FILE_ID, { type: 'activity', manufacturer: 'development', product: 1, serialNumber: 1, timeCreated: start }],
    [M.EVENT, { timestamp: start, event: 'timer', eventType: 'start' }],
    [M.RECORD, { timestamp: start, distance: 0 }],
    [M.RECORD, { timestamp: end, distance: metres }],
    [M.EVENT, { timestamp: end, event: 'timer', eventType: 'stopAll' }],
    [M.LAP, { timestamp: end, ...totals }],
    [M.SESSION, { timestamp: end, numLaps: 1, firstLapIndex: 0, ...totals }],
    [M.ACTIVITY, { timestamp: end, totalTimerTime: seconds, numSessions: 1, type: 'manual', event: 'activity', eventType: 'stop' }],
  ];
  for (const [number, message] of messages) encoder.onMesg(number, message);
  return encoder.close();
};
