import { describe, expect, it } from '@jest/globals';
import { Decoder, Stream } from '@garmin/fitsdk';

import { titanBuild } from '@/data/titan-build';
import { strengthActivityFit, type SentSet } from '@/integrations/garmin/fit';

type DecodedSet = {
  setType: string;
  repetitions?: number;
  weight?: number;
  duration: number;
  startTime: Date;
  category?: string[];
  categorySubtype?: number[];
};

const decode = (bytes: Uint8Array) => {
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  expect(decoder.checkIntegrity()).toBe(true);
  const { messages, errors } = decoder.read();
  expect(errors).toEqual([]);
  return messages as unknown as { setMesgs: DecodedSet[]; sessionMesgs: { sport: string; subSport: string; totalElapsedTime: number }[] };
};

const set = (exercise: string, completedAt: string, extra: Partial<SentSet> = {}): SentSet => ({
  exercise,
  weightKg: 50,
  reps: 10,
  completedAt,
  holdSeconds: false,
  ...extra,
});

describe('strengthActivityFit', () => {
  it('writes a strength session with each set, its weight and reps, and the rests between', () => {
    const { setMesgs, sessionMesgs } = decode(
      strengthActivityFit([
        set('Leg press', '2026-12-01T14:09:00.000Z', { weightKg: 110 }),
        set('Leg press', '2026-12-01T14:12:00.000Z', { weightKg: 110, reps: 8 }),
      ], new Date(0)),
    );
    expect(sessionMesgs[0]).toMatchObject({ sport: 'training', subSport: 'strengthTraining', totalElapsedTime: 225 });
    expect(setMesgs.map(({ setType, repetitions, weight, category, categorySubtype }) => ({ setType, repetitions, weight, category, categorySubtype }))).toEqual([
      { setType: 'active', repetitions: 10, weight: 110, category: ['squat'], categorySubtype: [0] },
      { setType: 'rest', repetitions: undefined, weight: undefined, category: undefined, categorySubtype: undefined },
      { setType: 'active', repetitions: 8, weight: 110, category: ['squat'], categorySubtype: [0] },
    ]);
  });

  it('starts a set no earlier than the one before it ended', () => {
    const { setMesgs } = decode(
      strengthActivityFit([set('Dead bug', '2026-12-01T14:38:01.000Z'), set('Dead bug', '2026-12-01T14:38:05.000Z')], new Date(0)),
    );
    expect(setMesgs.map((message) => message.setType)).toEqual(['active', 'active']);
    expect(setMesgs[1].startTime.toISOString()).toBe('2026-12-01T14:38:01.000Z');
    expect(setMesgs[1].duration).toBe(4);
  });

  it('sends a hold as seconds, not reps', () => {
    const { setMesgs } = decode(strengthActivityFit([set('Side plank', '2026-12-01T14:00:00.000Z', { reps: 30, weightKg: 0, holdSeconds: true })], new Date(0)));
    expect(setMesgs[0]).toMatchObject({ duration: 30, category: ['plank'], categorySubtype: [66] });
    expect(setMesgs[0].repetitions).toBeUndefined();
  });

  it('names every exercise in the Titan Build split with a Garmin exercise', () => {
    const names = [...new Set(titanBuild.sessions.flatMap((session) => session.exercises.map((exercise) => exercise.name)))];
    const { setMesgs } = decode(
      strengthActivityFit(names.map((name, index) => set(name, new Date(Date.UTC(2026, 11, 1, 14, index * 3)).toISOString())), new Date(0)),
    );
    const named = setMesgs.filter((message) => message.setType === 'active');
    expect(named).toHaveLength(names.length);
    for (const message of named) expect(message.category?.[0]).not.toBe('unknown');
  });

  it('never starts before the session day begins', () => {
    const midnight = new Date('2026-12-01T00:00:00.000Z');
    const { sessionMesgs } = decode(strengthActivityFit([set('Leg press', '2026-12-01T00:00:20.000Z')], midnight));
    expect((sessionMesgs[0] as unknown as { startTime: Date }).startTime.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });

  it('sends an exercise Garmin has no match for unnamed, keeping its weight and reps', () => {
    const { setMesgs } = decode(strengthActivityFit([set('Zercher carry', '2026-12-01T14:00:00.000Z')], new Date(0)));
    expect(setMesgs[0]).toMatchObject({ category: ['unknown'], repetitions: 10, weight: 50 });
  });
});
