import { validateBlock, type BlockDraft } from '@/ai/validate-block';
import type { LocalDate } from '@/data/types';

export type BlockRequest = { request: string; startDate: LocalDate; weeks: number };

/**
 * The dates a reply must match. Null when a plan arrives after the app restarted and no longer
 * knows what it asked for; the plan's own dates then stand, still checked by the validator.
 */
export type BlockDates = Pick<BlockRequest, 'startDate' | 'weeks'>;

/** Strict structured-output schema: every object closes its properties and lists them all as required. */
const closed = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const wholeNumber = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum });

export const blockSchema = closed({
  name: { type: 'string' },
  startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
  weeks: wholeNumber(1, 52),
  phases: {
    type: 'array',
    items: closed({
      fromWeek: wholeNumber(1, 52),
      toWeek: wholeNumber(1, 52),
      rirMin: wholeNumber(0, 5),
      rirMax: wholeNumber(0, 5),
      deload: { type: 'boolean' },
      note: { type: 'string' },
    }),
  },
  sessions: {
    type: 'array',
    items: closed({
      weekday: wholeNumber(1, 7),
      title: { type: 'string' },
      exercises: {
        type: 'array',
        items: closed({
          name: { type: 'string' },
          muscleGroup: { type: 'string' },
          loading: { type: 'string', enum: ['single', 'pair', 'unilateral'] },
          sets: wholeNumber(1, 10),
          repMin: { type: 'integer', minimum: 1 },
          repMax: { type: 'integer', minimum: 1 },
          measure: { type: 'string', enum: ['reps', 'seconds'] },
          restSec: wholeNumber(0, 600),
        }),
      },
    }),
  },
  runTargets: {
    type: 'array',
    items: closed({
      type: { type: 'string', enum: ['long', 'speed', 'easy'] },
      minMinutes: wholeNumber(1, 300),
      maxMinutes: wholeNumber(1, 300),
    }),
  },
});

export const instructions = `You plan strength training blocks for one person who lifts in a commercial gym and also runs.

Their usual week:
- A 4-day lifting split, for example Mon Chest + Triceps, Tue Lower + Core, Thu Back + Biceps, Fri Chest + Arms + Delts, with Wed, Sat and Sun for recovery walks. Follow their request when it asks for something different.
- 3 runs a week on whatever days fit: one long run of 35–45 minutes, one speed run of 15–25 minutes and one easy run of 15–25 minutes. Keep these run targets unless the request changes them.

Progression is double progression: when every working set hits the top of the rep range at the phase's reps in reserve (RIR), the next session adds the smallest weight increment; otherwise it adds reps. Rest 90–120 s on compound lifts and 60–90 s on isolation lifts. Finish longer blocks with a deload week at 3–4 RIR with fewer working sets.

Rules for the block:
- weekday is ISO: Monday is 1 and Sunday is 7. At most one session per weekday.
- Phases cover every week from 1 to the block's length exactly once, in order.
- loading says how one logged set counts. The user logs the load in one hand or on one implement and the reps for one side:
  - "single": one barbell, machine or cable with a bar.
  - "pair": two dumbbells at the same time.
  - "unilateral": one side at a time, such as a single-arm pushdown.
- measure is "seconds" for holds such as planks, with repMin and repMax in seconds; otherwise "reps".
- muscleGroup is a short lowercase name such as chest, back, quads, hamstrings, glutes, calves, biceps, triceps, side delts, rear delts or core.
- Each phase note is one short instruction for that phase.
- Name the block in two or three words.`;

/** The model's input: the user's request plus the dates the app has already fixed. */
export const buildInput = ({ request, startDate, weeks }: BlockRequest) =>
  `Request: ${request.trim()}\n\nStart date: ${startDate} (a Monday)\nLength: ${weeks} weeks`;

/**
 * Turns a model's JSON reply into a checked block. The app fixes the start date and length, so a
 * block that comes back with different ones is rejected rather than quietly corrected.
 */
export const readBlock = (json: string, request: BlockDates | null, source: string): BlockDraft => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error(`${source} returned a block that is not valid JSON`);
  }
  let block: BlockDraft;
  try {
    block = validateBlock(parsed);
  } catch (error) {
    throw new Error(`${source}'s block failed a check: ${(error as Error).message}`, { cause: error });
  }
  if (request && (block.startDate !== request.startDate || block.weeks !== request.weeks)) {
    throw new Error(`${source} planned ${block.weeks} weeks from ${block.startDate} instead of the dates asked for`);
  }
  return block;
};
