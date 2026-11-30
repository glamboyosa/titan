import { weekdayOf } from '@/data/schedule';
import type { Block, ExerciseTemplate, Phase, RunTarget, SessionTemplate, Weekday } from '@/data/types';

/** A generated block without its id: the app assigns ids, not the model. */
export type BlockDraft = Omit<Block, 'id'>;

const loadings: readonly string[] = ['single', 'pair', 'unilateral'] satisfies ExerciseTemplate['loading'][];
const measures: readonly string[] = ['reps', 'seconds'] satisfies ExerciseTemplate['measure'][];
const runTypes: readonly string[] = ['long', 'speed', 'easy'] satisfies RunTarget['type'][];

const fail = (path: string, problem: string): never => {
  throw new Error(`${path} ${problem}`);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const record = (value: unknown, path: string) => (isRecord(value) ? value : fail(path, 'is not an object'));

const list = (value: unknown, path: string) =>
  Array.isArray(value) && value.length > 0 ? (value as unknown[]) : fail(path, 'is not a non-empty list');

const text = (value: unknown, path: string) =>
  typeof value === 'string' && value.trim() !== '' ? value : fail(path, 'is not a non-empty string');

const integer = (value: unknown, path: string, min: number, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fail(path, `is not a whole number from ${min}${max === Number.MAX_SAFE_INTEGER ? ' up' : ` to ${max}`}`);

const oneOf = <T extends string>(value: unknown, options: readonly string[], path: string) =>
  typeof value === 'string' && options.includes(value) ? (value as T) : fail(path, `is not one of ${options.join(', ')}`);

const range = (min: number, max: number, path: string) => {
  if (min > max) fail(path, `has a minimum (${min}) above its maximum (${max})`);
};

const localDate = (value: unknown, path: string) => {
  const date = text(value, path);
  // Round-tripping through Date catches impossible days such as 2026-02-30 and months such as 13.
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    fail(path, 'is not a YYYY-MM-DD date');
  }
  return date;
};

const parsePhase = (value: unknown, path: string, weeks: number): Phase => {
  const phase = record(value, path);
  const result: Phase = {
    fromWeek: integer(phase.fromWeek, `${path}.fromWeek`, 1, weeks),
    toWeek: integer(phase.toWeek, `${path}.toWeek`, 1, weeks),
    rirMin: integer(phase.rirMin, `${path}.rirMin`, 0, 5),
    rirMax: integer(phase.rirMax, `${path}.rirMax`, 0, 5),
    deload: typeof phase.deload === 'boolean' ? phase.deload : fail(`${path}.deload`, 'is not true or false'),
    note: typeof phase.note === 'string' ? phase.note : fail(`${path}.note`, 'is not a string'),
  };
  range(result.fromWeek, result.toWeek, `${path} weeks`);
  range(result.rirMin, result.rirMax, `${path} RIR`);
  return result;
};

const parseExercise = (value: unknown, path: string): ExerciseTemplate => {
  const exercise = record(value, path);
  const result: ExerciseTemplate = {
    name: text(exercise.name, `${path}.name`),
    muscleGroup: text(exercise.muscleGroup, `${path}.muscleGroup`),
    loading: oneOf(exercise.loading, loadings, `${path}.loading`),
    sets: integer(exercise.sets, `${path}.sets`, 1, 10),
    repMin: integer(exercise.repMin, `${path}.repMin`, 1),
    repMax: integer(exercise.repMax, `${path}.repMax`, 1),
    measure: oneOf(exercise.measure, measures, `${path}.measure`),
    restSec: integer(exercise.restSec, `${path}.restSec`, 0, 600),
  };
  range(result.repMin, result.repMax, `${path} reps`);
  return result;
};

const parseSession = (value: unknown, path: string): SessionTemplate => {
  const session = record(value, path);
  return {
    weekday: integer(session.weekday, `${path}.weekday`, 1, 7) as Weekday,
    title: text(session.title, `${path}.title`),
    exercises: list(session.exercises, `${path}.exercises`).map((exercise, index) =>
      parseExercise(exercise, `${path}.exercises[${index}]`),
    ),
  };
};

const parseRunTarget = (value: unknown, path: string): RunTarget => {
  const target = record(value, path);
  const result: RunTarget = {
    type: oneOf(target.type, runTypes, `${path}.type`),
    minMinutes: integer(target.minMinutes, `${path}.minMinutes`, 1, 300),
    maxMinutes: integer(target.maxMinutes, `${path}.maxMinutes`, 1, 300),
  };
  range(result.minMinutes, result.maxMinutes, `${path} minutes`);
  return result;
};

/**
 * Checks a generated block against the rules the calendar and logging rely on, and returns it
 * typed. Throws an Error naming the first field that breaks a rule.
 */
export const validateBlock = (value: unknown): BlockDraft => {
  const block = record(value, 'block');
  const startDate = localDate(block.startDate, 'startDate');
  // The calendar lays weeks out Monday to Sunday from the start date.
  if (weekdayOf(startDate) !== 1) fail('startDate', 'is not a Monday');
  const weeks = integer(block.weeks, 'weeks', 1, 52);

  const phases = list(block.phases, 'phases').map((phase, index) => parsePhase(phase, `phases[${index}]`, weeks));
  // `dayPlan` takes the first phase that contains a week, so overlaps would hide a phase.
  for (let week = 1; week <= weeks; week += 1) {
    const covering = phases.filter((phase) => phase.fromWeek <= week && week <= phase.toWeek).length;
    if (covering === 0) fail('phases', `leave week ${week} without a phase`);
    if (covering > 1) fail('phases', `overlap on week ${week}`);
  }

  const sessions = list(block.sessions, 'sessions').map((session, index) =>
    parseSession(session, `sessions[${index}]`),
  );
  const weekdays = sessions.map((session) => session.weekday);
  if (new Set(weekdays).size !== weekdays.length) fail('sessions', 'put two sessions on the same weekday');

  const runTargets = Array.isArray(block.runTargets)
    ? block.runTargets.map((target, index) => parseRunTarget(target, `runTargets[${index}]`))
    : fail('runTargets', 'is not a list');

  return { name: text(block.name, 'name'), startDate, weeks, phases, sessions, runTargets };
};
