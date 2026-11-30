import { runsLeft } from '@/data/runs';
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
