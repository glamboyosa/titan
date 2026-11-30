import { nrcRunUrl, pickGuidedRun } from '@/data/nrc-runs';

describe('pickGuidedRun', () => {
  it('picks a run of the type inside the target length, never a longer one', () => {
    for (const roll of [0, 0.25, 0.5, 0.75, 0.999]) {
      const run = pickGuidedRun({ type: 'speed', minMinutes: 15, maxMinutes: 25 }, () => roll);
      expect(run.type).toBe('speed');
      expect(run.minutes).toBeGreaterThanOrEqual(15);
      expect(run.minutes).toBeLessThanOrEqual(25);
    }
    expect(pickGuidedRun({ type: 'easy', minMinutes: 20, maxMinutes: 20 }, () => 0.999).minutes).toBe(20);
  });

  it('varies with the roll', () => {
    const target = { type: 'long' as const, minMinutes: 35, maxMinutes: 45 };
    expect(pickGuidedRun(target, () => 0).id).not.toBe(pickGuidedRun(target, () => 0.999).id);
  });

  it('falls back to the closest run of the type when none fits', () => {
    expect(pickGuidedRun({ type: 'long', minMinutes: 60, maxMinutes: 90 }, () => 0).minutes).toBe(45);
  });
});

describe('nrcRunUrl', () => {
  it('links to the run through NRC', () => {
    expect(nrcRunUrl('COLD_RUN')).toBe(
      'https://nikerunclub.sng.link/A6sko/96h7?_dl=x-callback-url/audioguidedrun/details?id%3DCOLD_RUN',
    );
  });
});
