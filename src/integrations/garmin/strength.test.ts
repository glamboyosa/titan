import { describe, expect, it } from '@jest/globals';

import fixture from '@/integrations/garmin/__fixtures__/exercise-sets.json';
import { parseExerciseSets, titanExerciseName } from '@/integrations/garmin/strength';

describe('titanExerciseName', () => {
  it('maps Garmin names and categories to Titan exercises', () => {
    expect(titanExerciseName('BENCH_PRESS', 'INCLINE_DUMBBELL_BENCH_PRESS')).toBe('Incline dumbbell press');
    expect(titanExerciseName('CALF_RAISE', 'SEATED_CALF_RAISE')).toBe('Calf raise');
  });

  it('reads the names Titan sends back as the Titan exercises sent', () => {
    expect(titanExerciseName('CORE', 'CABLE_CORE_PRESS')).toBe('Pallof press');
    expect(titanExerciseName('LEG_CURL', 'LEG_CURL')).toBe('Seated leg curl');
    expect(titanExerciseName('LATERAL_RAISE', 'BENT_OVER_LATERAL_RAISE')).toBe('Rear delt fly');
    expect(titanExerciseName('FLYE', 'CABLE_CROSSOVER')).toBe('Cable fly');
  });

  it('keeps a readable Garmin name when nothing matches', () => {
    expect(titanExerciseName('PULL_UP', 'WEIGHTED_PULL_UP')).toBe('Weighted pull up');
    expect(titanExerciseName('CRUNCH', null)).toBe('Crunch');
  });
});

describe('parseExerciseSets', () => {
  it('keeps working sets, picks the likeliest exercise and converts grams to kg', () => {
    expect(parseExerciseSets(fixture)).toEqual([
      { exercise: 'Incline dumbbell press', weightKg: 22, reps: 8, startTime: '2025-03-03T18:02:10.000Z' },
      { exercise: 'Calf raise', weightKg: 61.24, reps: 15, startTime: '2025-03-03T18:05:00.000Z' },
      { exercise: 'Weighted pull up', weightKg: 0, reps: 6, startTime: '2025-03-03T18:08:00.000Z' },
    ]);
  });

  it('reads an activity recorded without sets as empty', () => {
    expect(parseExerciseSets({ activityId: 1, exerciseSets: null })).toEqual([]);
    expect(parseExerciseSets({ activityId: 1 })).toEqual([]);
  });

  it('rejects a malformed response', () => {
    expect(() => parseExerciseSets(null)).toThrow('unexpected shape');
    expect(() => parseExerciseSets({ exerciseSets: [{ repetitionCount: 5 }] })).toThrow('unexpected shape');
    expect(() => parseExerciseSets({ exerciseSets: [{ setType: 'ACTIVE', startTime: '2025-03-03T18:02:10Z' }] })).toThrow('unexpected shape');
  });
});
