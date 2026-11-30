import { describe, expect, it } from '@jest/globals';

import { validateBlock } from '@/ai/validate-block';
import { titanBuild } from '@/data/titan-build';

const { id: _id, ...seed } = titanBuild;

/** The seed block as the model would send it, with one part replaced. */
const draft = (changes: Record<string, unknown> = {}) => structuredClone({ ...seed, ...changes });

const withExercise = (changes: Record<string, unknown>) => {
  const block = draft();
  Object.assign(block.sessions[0].exercises[0], changes);
  return block;
};

describe('validateBlock', () => {
  it('accepts a real block and returns it unchanged', () => {
    expect(validateBlock(draft())).toEqual(seed);
  });

  it('rejects an unknown loading value', () => {
    expect(() => validateBlock(withExercise({ loading: 'double' }))).toThrow(
      'sessions[0].exercises[0].loading is not one of single, pair, unilateral',
    );
  });

  it('rejects a week that no phase covers', () => {
    const phases = seed.phases.filter((phase) => phase.fromWeek !== 7);
    expect(() => validateBlock(draft({ phases }))).toThrow('phases leave week 7 without a phase');
  });

  it('rejects phases that overlap', () => {
    const phases = [...seed.phases, { ...seed.phases[0], fromWeek: 2, toWeek: 2 }];
    expect(() => validateBlock(draft({ phases }))).toThrow('phases overlap on week 2');
  });

  it('rejects a phase that runs past the last week', () => {
    const phases = [...seed.phases.slice(0, -1), { ...seed.phases[4], toWeek: 9 }];
    expect(() => validateBlock(draft({ phases }))).toThrow('phases[4].toWeek is not a whole number from 1 to 8');
  });

  it('rejects a start date that is not a Monday', () => {
    expect(() => validateBlock(draft({ startDate: '2026-11-17' }))).toThrow('startDate is not a Monday');
  });

  it.each(['2026-02-30', '2026-13-01'])('rejects the impossible date %s', (startDate) => {
    expect(() => validateBlock(draft({ startDate }))).toThrow('startDate is not a YYYY-MM-DD date');
  });

  it.each([0, 8, 2.5])('rejects weekday %s', (weekday) => {
    const block = draft();
    block.sessions[0].weekday = weekday as 1;
    expect(() => validateBlock(block)).toThrow('sessions[0].weekday is not a whole number from 1 to 7');
  });

  it('rejects two sessions on the same weekday', () => {
    const block = draft();
    block.sessions[1].weekday = block.sessions[0].weekday;
    expect(() => validateBlock(block)).toThrow('sessions put two sessions on the same weekday');
  });

  it('rejects a rep range that runs backwards', () => {
    expect(() => validateBlock(withExercise({ repMin: 12, repMax: 8 }))).toThrow(
      'sessions[0].exercises[0] reps has a minimum (12) above its maximum (8)',
    );
  });

  it('rejects a missing field', () => {
    const { name: _name, ...nameless } = draft();
    expect(() => validateBlock(nameless)).toThrow('name is not a non-empty string');
  });

  it('rejects a session with no exercises', () => {
    const block = draft();
    block.sessions[0].exercises = [];
    expect(() => validateBlock(block)).toThrow('sessions[0].exercises is not a non-empty list');
  });

  it('accepts a block with no run targets', () => {
    expect(validateBlock(draft({ runTargets: [] })).runTargets).toEqual([]);
  });
});
