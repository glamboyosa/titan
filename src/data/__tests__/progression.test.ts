import { plannedSets, suggestNext } from '@/data/progression';
import { titanBuild } from '@/data/titan-build';
import type { ExerciseTemplate } from '@/data/types';

const exercise = (name: string): ExerciseTemplate => {
  const found = titanBuild.sessions.flatMap((session) => session.exercises).find((entry) => entry.name === name);
  if (!found) throw new Error(`No exercise ${name}`);
  return found;
};

const inclinePress = exercise('Incline dumbbell press'); // pair, 3 × 6–10
const legPress = exercise('Leg press'); // single, 3 × 8–12
const sidePlank = exercise('Side plank'); // seconds, 2 × 20–40
const deadBug = exercise('Dead bug'); // bodyweight, 2 × 8–10
const [weekOne, , , , deload] = titanBuild.phases;

describe('suggestNext', () => {
  it('has nothing to suggest before the first session', () => {
    expect(suggestNext(legPress, [], weekOne)).toBeNull();
  });

  it('adds 2.5 kg on a machine once every set hits the top of the range', () => {
    const last = [{ weightKg: 100, reps: 12 }, { weightKg: 100, reps: 12 }, { weightKg: 100, reps: 12 }];
    expect(suggestNext(legPress, last, weekOne)).toEqual({ weightKg: 102.5, reps: 8 });
  });

  it('adds 2.5 kg per hand on dumbbells, the next pair up at this gym', () => {
    const last = [{ weightKg: 20, reps: 10 }, { weightKg: 20, reps: 10 }, { weightKg: 20, reps: 10 }];
    expect(suggestNext(inclinePress, last, weekOne)).toEqual({ weightKg: 22.5, reps: 6 });
  });

  it('keeps the weight and adds a rep to the weakest set when one set fell short', () => {
    const last = [{ weightKg: 22, reps: 10 }, { weightKg: 22, reps: 9 }, { weightKg: 22, reps: 7 }];
    expect(suggestNext(inclinePress, last, weekOne)).toEqual({ weightKg: 22, reps: 8 });
  });

  it('does not add weight when fewer sets than planned were done at the top weight', () => {
    const last = [{ weightKg: 100, reps: 12 }, { weightKg: 100, reps: 12 }];
    expect(suggestNext(legPress, last, weekOne)).toEqual({ weightKg: 100, reps: 12 });
  });

  it('judges progress on the heaviest weight used', () => {
    const last = [{ weightKg: 90, reps: 12 }, { weightKg: 100, reps: 9 }, { weightKg: 100, reps: 10 }];
    expect(suggestNext(legPress, last, weekOne)).toEqual({ weightKg: 100, reps: 10 });
  });

  it('progresses holds in 5-second steps', () => {
    expect(suggestNext(sidePlank, [{ weightKg: 0, reps: 25 }, { weightKg: 0, reps: 30 }], weekOne)).toEqual({ weightKg: 0, reps: 30 });
  });

  it('never adds weight to bodyweight work', () => {
    expect(suggestNext(deadBug, [{ weightKg: 0, reps: 10 }, { weightKg: 0, reps: 10 }], weekOne)).toEqual({ weightKg: 0, reps: 10 });
  });
});

describe('suggestNext in a deload', () => {
  it('holds the load and drops reps to the bottom of the range', () => {
    const last = [{ weightKg: 100, reps: 12 }, { weightKg: 100, reps: 12 }, { weightKg: 100, reps: 12 }];
    expect(suggestNext(legPress, last, deload)).toEqual({ weightKg: 100, reps: 8 });
  });
});

describe('plannedSets', () => {
  it('keeps the written sets outside a deload', () => {
    expect(plannedSets(legPress, weekOne)).toBe(3);
  });

  it('cuts sets in the deload but never below one', () => {
    expect(plannedSets(legPress, deload)).toBe(2);
    expect(plannedSets(deadBug, deload)).toBe(1);
  });
});
