import { summarizeActivities } from '@/data/activities';
import type { Evidence } from '@/data/types';

const row = (overrides: Partial<Omit<Evidence, 'date'>>): Omit<Evidence, 'date'> => ({
  source: 'garmin',
  kind: 'run',
  runType: null,
  externalId: 'x',
  durationMin: null,
  distanceKm: null,
  ...overrides,
});

describe('summarizeActivities', () => {
  it('shows a run reported by Strava and Garmin once, from Strava', () => {
    const tiles = summarizeActivities([
      row({ source: 'garmin', externalId: 'g1', durationMin: 31, distanceKm: 5 }),
      row({ source: 'strava', externalId: 's1', runType: 'easy', durationMin: 32.4, distanceKm: 5.14 }),
    ]);
    expect(tiles).toEqual([{ kind: 'run', label: 'easy run', value: '32', unit: 'min · 5.1 km' }]);
  });

  it('adds a walk logged by hand to the walks the watch recorded', () => {
    const tiles = summarizeActivities([
      row({ source: 'strava', kind: 'walk', externalId: 's1', durationMin: 30, distanceKm: 2.5 }),
      row({ source: 'garmin', kind: 'walk', externalId: 'g1', durationMin: 30, distanceKm: 2.5 }),
      row({ source: 'manual', kind: 'walk', externalId: '2026-12-01T18:00:00.000Z', durationMin: 60, distanceKm: 4.8 }),
    ]);
    expect(tiles).toEqual([{ kind: 'walk', label: 'Walk', value: '90', unit: 'min · 7.3 km' }]);
  });

  it('adds up two strength entries without counting them', () => {
    expect(
      summarizeActivities([
        row({ source: 'strava', kind: 'strength', externalId: 'a', durationMin: 30 }),
        row({ source: 'strava', kind: 'strength', externalId: 'b', durationMin: 12 }),
      ]),
    ).toEqual([{ kind: 'strength', label: 'Strength', value: '42', unit: 'min' }]);
  });

  it('adds up two runs from one source and orders strength, run, visit', () => {
    const tiles = summarizeActivities([
      row({ source: 'gymmaster', kind: 'visit', externalId: 'v1' }),
      row({ externalId: 'r1', durationMin: 20 }),
      row({ externalId: 'r2', durationMin: 15 }),
      row({ kind: 'strength', externalId: 'st1', durationMin: 55 }),
    ]);
    expect(tiles).toEqual([
      { kind: 'strength', label: 'Strength', value: '55', unit: 'min' },
      { kind: 'run', label: '2 runs', value: '35', unit: 'min' },
      { kind: 'visit', label: 'Gym', value: '✓' },
    ]);
  });

  it('shows distance when a run has no minutes', () => {
    expect(summarizeActivities([row({ distanceKm: 4.96 })])).toEqual([{ kind: 'run', label: 'Run', value: '5', unit: 'km' }]);
  });

  it('marks an activity without minutes as done', () => {
    expect(summarizeActivities([row({ source: 'manual' })])).toEqual([{ kind: 'run', label: 'Run', value: '✓' }]);
  });
});
