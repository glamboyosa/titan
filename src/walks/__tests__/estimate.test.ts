import { describe, expect, it } from '@jest/globals';

import { defaultPace, estimateWalk, parsePace, walkCalories } from '@/walks/estimate';

describe('estimateWalk', () => {
  it('turns minutes into steps and distance at the default pace', () => {
    const { steps, km } = estimateWalk(60, defaultPace);
    expect(steps).toBe(6000);
    expect(km).toBeCloseTo(4.828, 3);
  });

  it('follows a saved pace', () => {
    expect(estimateWalk(30, { stepsPerMinute: 110, minutesPerMile: 15 })).toEqual({ steps: 3300, km: 2 * 1.609344 });
  });
});

describe('walkCalories', () => {
  it('burns more at a faster pace and with more weight', () => {
    expect(walkCalories(60, 4.828, 119)).toBe(Math.round(3.5 * 119));
    expect(walkCalories(60, 6.437, 119)).toBeGreaterThan(walkCalories(60, 4.828, 119));
    expect(walkCalories(60, 4.828, 80)).toBeLessThan(walkCalories(60, 4.828, 119));
  });
});

describe('parsePace', () => {
  it('keeps valid values and falls back for missing or bad ones', () => {
    expect(parsePace(null)).toEqual(defaultPace);
    expect(parsePace('not json')).toEqual(defaultPace);
    expect(parsePace(JSON.stringify({ stepsPerMinute: 115, minutesPerMile: -3 }))).toEqual({ stepsPerMinute: 115, minutesPerMile: 20 });
  });
});
