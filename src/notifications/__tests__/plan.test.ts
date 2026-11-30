import { titanBuild } from '@/data/titan-build';
import type { Away } from '@/data/types';
import {
  defaultSettings,
  formatClock,
  isPlannedId,
  morningReminders,
  nextRunNudgeDate,
  parseSettings,
  planNotifications,
  runNudge,
} from '@/notifications/plan';

// Titan Build runs Mon 16 Nov 2026 to Sun 10 Jan 2027, training Mon, Tue, Thu and Fri.
const blocks = [titanBuild];
const noAway: Away[] = [];
const eight = 8 * 60;
const at = (year: number, month: number, day: number, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute);

const summary = (planned: { id: string; fireAt: Date; title: string }[]) =>
  planned.map(({ id, fireAt, title }) => ({ id, time: `${fireAt.getHours()}:${fireAt.getMinutes()}`, title }));

describe('morningReminders', () => {
  it('names the session on each training day of the coming week, at the chosen time', () => {
    expect(summary(morningReminders(blocks, noAway, at(2026, 11, 30, 6), 7 * 60 + 30))).toEqual([
      { id: 'morning-2026-11-30', time: '7:30', title: 'Today: Chest + Triceps' },
      { id: 'morning-2026-12-01', time: '7:30', title: 'Today: Lower + Core' },
      { id: 'morning-2026-12-03', time: '7:30', title: 'Today: Back + Biceps' },
      { id: 'morning-2026-12-04', time: '7:30', title: 'Today: Chest + Arms + Delts' },
    ]);
  });

  it('skips today once the reminder time has passed, and reaches the next Monday', () => {
    const ids = morningReminders(blocks, noAway, at(2026, 11, 30, 9), eight).map((entry) => entry.id);
    expect(ids).toEqual(['morning-2026-12-01', 'morning-2026-12-03', 'morning-2026-12-04']);
    const fromTuesday = morningReminders(blocks, noAway, at(2026, 12, 1, 9), eight).map((entry) => entry.id);
    expect(fromTuesday.at(-1)).toBe('morning-2026-12-07');
  });

  it('sends nothing on away days', () => {
    const away: Away[] = [{ id: 1, startDate: '2026-12-01', endDate: '2026-12-03', note: '' }];
    const ids = morningReminders(blocks, away, at(2026, 11, 30, 6), eight).map((entry) => entry.id);
    expect(ids).toEqual(['morning-2026-11-30', 'morning-2026-12-04']);
  });

  it('stops where the block ends', () => {
    const ids = morningReminders(blocks, noAway, at(2027, 1, 7, 6), eight).map((entry) => entry.id);
    expect(ids).toEqual(['morning-2027-01-07', 'morning-2027-01-08']);
  });

  it('sends nothing with no block scheduled', () => {
    expect(morningReminders([], noAway, at(2026, 11, 30, 6), eight)).toEqual([]);
  });
});

describe('runNudge', () => {
  it('targets this Thursday evening until it passes, then next week', () => {
    expect(nextRunNudgeDate(at(2026, 11, 30, 9))).toBe('2026-12-03');
    expect(nextRunNudgeDate(at(2026, 12, 3, 17, 59))).toBe('2026-12-03');
    expect(nextRunNudgeDate(at(2026, 12, 3, 18))).toBe('2026-12-10');
    expect(nextRunNudgeDate(at(2026, 12, 6, 20))).toBe('2026-12-10');
  });

  it('lists the run slots still open', () => {
    expect(summary([runNudge(blocks, noAway, at(2026, 11, 30, 9), [{ runType: 'speed' }])!])).toEqual([
      { id: 'runs-2026-12-03', time: '18:0', title: '2 runs left: Long, Easy' },
    ]);
    expect(runNudge(blocks, noAway, at(2026, 11, 30, 9), [{ runType: 'long' }, { runType: null }])?.title).toBe(
      '1 run left: Speed',
    );
  });

  it('stays quiet once every slot is filled', () => {
    const runs = [{ runType: 'long' as const }, { runType: 'speed' as const }, { runType: 'easy' as const }];
    expect(runNudge(blocks, noAway, at(2026, 11, 30, 9), runs)).toBeNull();
  });

  it('stays quiet on an away Thursday and outside the block', () => {
    const away: Away[] = [{ id: 1, startDate: '2026-12-03', endDate: '2026-12-03', note: '' }];
    expect(runNudge(blocks, away, at(2026, 11, 30, 9), [])).toBeNull();
    expect(runNudge(blocks, noAway, at(2027, 1, 8, 9), [])).toBeNull();
  });
});

const kinds = (settings: Partial<typeof defaultSettings>) =>
  planNotifications({ blocks, away: noAway, now: at(2026, 11, 30, 6), settings: { ...defaultSettings, ...settings }, weekRuns: [] }).map(
    (entry) => entry.kind,
  );

describe('planNotifications', () => {

  it('plans only what the settings turn on', () => {
    expect(kinds({})).toEqual([]);
    expect(kinds({ morning: true })).toEqual(['morning', 'morning', 'morning', 'morning']);
    expect(kinds({ runNudge: true })).toEqual(['runs']);
  });

  it('owns only its own identifiers', () => {
    expect(isPlannedId('morning-2026-11-30')).toBe(true);
    expect(isPlannedId('runs-2026-12-03')).toBe(true);
    expect(isPlannedId('rest')).toBe(false);
  });
});

describe('settings', () => {
  it('falls back to defaults for missing or malformed values', () => {
    expect(parseSettings(null)).toEqual(defaultSettings);
    expect(parseSettings('not json')).toEqual(defaultSettings);
    expect(parseSettings('{"morning":true,"morningAt":2000,"restTimer":"yes"}')).toEqual({ ...defaultSettings, morning: true });
    expect(parseSettings('{"runNudge":true,"morningAt":405}')).toEqual({ ...defaultSettings, runNudge: true, morningAt: 405 });
  });

  it('formats the reminder time', () => {
    expect(formatClock(eight)).toBe('08:00');
    expect(formatClock(21 * 60 + 45)).toBe('21:45');
  });
});
