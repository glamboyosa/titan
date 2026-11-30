import { classifyRun, runsLeft } from '@/data/runs';
import { titanBuild } from '@/data/titan-build';

const types = (targets: ReturnType<typeof runsLeft>) => targets.map((target) => target.type);

describe('runsLeft', () => {
  const targets = titanBuild.runTargets;

  it('leaves all three runs open at the start of the week', () => {
    expect(types(runsLeft(targets, []))).toEqual(['long', 'speed', 'easy']);
  });

  it('closes the target a typed run matches', () => {
    expect(types(runsLeft(targets, [{ runType: 'speed' }]))).toEqual(['long', 'easy']);
  });

  it('counts an untyped run against the last open target', () => {
    expect(types(runsLeft(targets, [{ runType: 'long' }, { runType: null }]))).toEqual(['speed']);
  });

  it('counts a second run of a type already done towards the weekly total', () => {
    expect(types(runsLeft(targets, [{ runType: 'easy' }, { runType: 'easy' }]))).toEqual(['long']);
  });

  it('never goes below zero when there are more runs than targets', () => {
    const runs = [{ runType: null }, { runType: null }, { runType: null }, { runType: null }];
    expect(runsLeft(targets, runs)).toEqual([]);
  });
});

describe('classifyRun', () => {
  // Median of these is 6 min/km.
  const history = [5.5, 6, 6.5];

  it('calls 30 minutes or more a long run, whatever the pace', () => {
    expect(classifyRun({ durationMin: 30, distanceKm: 6 }, history)).toBe('long');
  });

  it('calls a short run faster than the median pace a speed run', () => {
    expect(classifyRun({ durationMin: 20, distanceKm: 4 }, history)).toBe('speed');
  });

  it('calls a short run at or slower than the median pace an easy run', () => {
    expect(classifyRun({ durationMin: 18, distanceKm: 3 }, history)).toBe('easy');
    expect(classifyRun({ durationMin: 21, distanceKm: 3 }, history)).toBe('easy');
  });

  it('falls back to duration alone without a distance or enough history', () => {
    expect(classifyRun({ durationMin: 20, distanceKm: null }, history)).toBe('easy');
    expect(classifyRun({ durationMin: 20, distanceKm: 4 }, [6, 6.5])).toBe('easy');
    expect(classifyRun({ durationMin: 40, distanceKm: null }, [])).toBe('long');
  });

  it('leaves a run with no duration untyped', () => {
    expect(classifyRun({ durationMin: null, distanceKm: 5 }, history)).toBeNull();
  });
});
