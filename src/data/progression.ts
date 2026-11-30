import type { ExerciseTemplate, Phase } from '@/data/types';

export type LoggedSet = { weightKg: number; reps: number };

/** The smallest jump: dumbbells usually go up 2 kg per hand, bars and stacks 2.5 kg. */
export const weightStep = (exercise: ExerciseTemplate) => (exercise.loading === 'pair' ? 2 : 2.5);

/** Holds progress in 5-second steps, reps one at a time. */
export const repStep = (exercise: ExerciseTemplate) => (exercise.measure === 'seconds' ? 5 : 1);

/** A deload cuts working sets by roughly 40% (the plan says a third to a half), never below one. */
export const plannedSets = (exercise: ExerciseTemplate, phase: Phase) =>
  phase.deload ? Math.max(1, Math.round(exercise.sets * 0.6)) : exercise.sets;

/**
 * Double progression from last session's sets. When every planned set at the top weight reached
 * the top of the range, add the smallest weight step and drop back to the bottom of the range.
 * Otherwise keep the weight and aim for one more step on the weakest set. Bodyweight work
 * (0 kg) only ever progresses reps. In a deload week the load holds and reps drop to the bottom.
 */
export const suggestNext = (exercise: ExerciseTemplate, last: LoggedSet[], phase: Phase): LoggedSet | null => {
  if (last.length === 0) return null;
  const topWeight = Math.max(...last.map((set) => set.weightKg));
  // A deload keeps the load and backs off: bottom of the range, never a weight jump.
  if (phase.deload) return { weightKg: topWeight, reps: exercise.repMin };
  const atTop = last.filter((set) => set.weightKg === topWeight);
  const hitTop = atTop.length >= exercise.sets && atTop.every((set) => set.reps >= exercise.repMax);

  if (hitTop && topWeight > 0) return { weightKg: topWeight + weightStep(exercise), reps: exercise.repMin };
  const weakest = Math.min(...atTop.map((set) => set.reps));
  return { weightKg: topWeight, reps: Math.min(exercise.repMax, Math.max(exercise.repMin, weakest + repStep(exercise))) };
};
