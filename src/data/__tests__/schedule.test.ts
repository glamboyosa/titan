import { addDays, blockOn, currentBlock, daysBetween, dayPlan, formatDay, formatRange, nextBlock, sessionsBetween, loggedShiftTargets, shiftSession, shiftTargets, startOfWeek, toLocalDate, weekdayOf } from '@/data/schedule';
import { titanBuild } from '@/data/titan-build';
import type { Away, Block } from '@/data/types';

const noAway: Away[] = [];

describe('date helpers', () => {
  it('formats a Date as a local YYYY-MM-DD string', () => {
    expect(toLocalDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
  });

  it('counts whole days across a month and year boundary', () => {
    expect(daysBetween('2026-12-28', '2027-01-04')).toBe(7);
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
  });

  it('finds the Monday of a week, including from a Sunday', () => {
    expect(startOfWeek('2026-12-06')).toBe('2026-11-30');
    expect(startOfWeek('2026-11-30')).toBe('2026-11-30');
    expect(startOfWeek('2027-01-01')).toBe('2026-12-28');
  });

  it('formats days and ranges for labels', () => {
    expect(formatDay('2026-11-30')).toBe('Mon 30 Nov');
    expect(formatRange('2026-12-04', '2026-12-07')).toBe('Dec 4–7');
    expect(formatRange('2026-12-30', '2027-01-02')).toBe('Dec 30 – Jan 2');
    expect(formatRange('2026-12-30', '2027-12-02')).toBe('Dec 30 – Dec 2');
  });

  it('numbers weekdays from Monday as 1 to Sunday as 7', () => {
    expect(weekdayOf('2026-11-30')).toBe(1);
    expect(weekdayOf('2026-12-06')).toBe(7);
  });
});

describe('dayPlan for Titan Build', () => {
  it("puts Monday 30 Nov in week 3 with Chest + Triceps and the week 3 phase", () => {
    const plan = dayPlan(titanBuild, '2026-11-30', noAway);
    expect(plan).toMatchObject({ kind: 'session', week: 3, phase: { rirMin: 1, rirMax: 3 } });
    expect(plan.kind === 'session' && plan.session.title).toBe('Chest + Triceps');
  });

  it('treats Wednesday as a rest day inside the block', () => {
    expect(dayPlan(titanBuild, '2026-12-02', noAway)).toMatchObject({ kind: 'rest', week: 3 });
  });

  it('starts on day one and ends after the last day of week 8', () => {
    expect(dayPlan(titanBuild, '2026-11-15', noAway).kind).toBe('outside');
    expect(dayPlan(titanBuild, '2026-11-16', noAway)).toMatchObject({ kind: 'session', week: 1 });
    expect(dayPlan(titanBuild, '2027-01-10', noAway)).toMatchObject({ kind: 'rest', week: 8 });
    expect(dayPlan(titanBuild, '2027-01-11', noAway).kind).toBe('outside');
  });

  it('marks week 8 as the deload', () => {
    expect(dayPlan(titanBuild, '2027-01-04', noAway)).toMatchObject({ kind: 'session', phase: { deload: true } });
  });

  it('lets away dates override a planned session, inclusive of both ends', () => {
    const away: Away[] = [{ id: 1, startDate: '2026-12-04', endDate: '2026-12-07', note: 'Trip' }];
    expect(dayPlan(titanBuild, '2026-12-04', away)).toMatchObject({ kind: 'away', week: 3, away: { note: 'Trip' } });
    expect(dayPlan(titanBuild, '2026-12-07', away).kind).toBe('away');
    expect(dayPlan(titanBuild, '2026-12-08', away).kind).toBe('session');
  });
});

describe('sessionsBetween', () => {
  it('counts planned sessions in an away trip, inclusive of both ends', () => {
    // Fri 4 Dec to Mon 7 Dec: Friday's and Monday's sessions.
    expect(sessionsBetween(() => titanBuild, '2026-12-04', '2026-12-07')).toBe(2);
  });

  it('ignores days outside the block', () => {
    expect(sessionsBetween(() => titanBuild, '2027-01-08', '2027-01-20')).toBe(1);
  });
});

describe('Titan Build seed', () => {
  it('has a phase for every week, with no gaps or overlaps', () => {
    const covered = titanBuild.phases.flatMap((phase) =>
      Array.from({ length: phase.toWeek - phase.fromWeek + 1 }, (_, index) => phase.fromWeek + index),
    );
    expect(covered).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('blocks by date', () => {
  // Titan Build runs Nov 16 – Jan 10. The next block starts mid-way, on Mon Dec 7.
  const next: Block = { ...titanBuild, id: 'next', name: 'Next', startDate: '2026-12-07', weeks: 4 };
  // Newest accepted first, as `listBlocks` returns them.
  const blocks = [next, titanBuild];

  it('keeps the current block before the next one starts', () => {
    expect(blockOn(blocks, '2026-12-06')).toBe(titanBuild);
    expect(currentBlock(blocks, '2026-12-06')).toBe(titanBuild);
    expect(nextBlock(blocks, '2026-12-06')).toBe(next);
  });

  it('hands over on the start day, where the later start wins the overlap', () => {
    expect(blockOn(blocks, '2026-12-07')).toBe(next);
    expect(nextBlock(blocks, '2026-12-07')).toBeNull();
  });

  it('keeps the newer block after the old one ends', () => {
    const longer: Block = { ...next, weeks: 8 };
    expect(blockOn([longer, titanBuild], '2027-01-11')).toBe(longer);
  });

  it('goes back to the old block for its last days when the newer one ends first', () => {
    // The 4-week block ends Jan 3; only Titan Build's range still contains Jan 4–10.
    expect(blockOn(blocks, '2027-01-04')).toBe(titanBuild);
    expect(blockOn(blocks, '2027-01-11')).toBeNull();
    expect(currentBlock(blocks, '2027-01-11')).toBe(titanBuild);
  });

  it('takes the block accepted later when two start on the same day', () => {
    const redo = { ...next, id: 'redo' };
    expect(blockOn([redo, next, titanBuild], '2026-12-07')).toBe(redo);
  });

  it('picks up after a gap between blocks', () => {
    const later: Block = { ...titanBuild, id: 'later', startDate: '2027-02-01', weeks: 4 };
    const both = [later, titanBuild];
    expect(blockOn(both, '2027-01-11')).toBeNull();
    expect(currentBlock(both, '2027-01-11')).toBe(titanBuild);
    expect(nextBlock(both, '2027-01-11')).toBe(later);
    expect(blockOn(both, '2027-02-01')).toBe(later);
  });

  it('counts away sessions by the block that plans each day', () => {
    // From Dec 7 the next block trains only on Wednesdays.
    const wednesdays: Block = { ...next, sessions: [{ ...titanBuild.sessions[0], weekday: 3 }] };
    const blockFor = (date: string) => blockOn([wednesdays, titanBuild], date);
    // Fri Dec 4 under Titan Build, then Wed Dec 9 under the next block; Titan alone would count 3.
    expect(sessionsBetween(blockFor, '2026-12-04', '2026-12-09')).toBe(2);
  });

  it('frames today with the next block when none has started', () => {
    expect(currentBlock([next], '2026-11-30')).toBe(next);
  });
});

// Week 3 of Titan Build: Mon 30 Nov, Tue 1, Thu 3 and Fri 4 Dec have sessions; Wed 2 and Sat 5 are free.
const titles = (block: Block, away = noAway) =>
  ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((date) => {
    const plan = dayPlan(block, date, away);
    return plan.kind === 'session' ? plan.session.title : plan.kind;
  });

describe('shifting sessions', () => {
  const none = new Set<string>();
  const shifted = (block: Block, from: string, to: string, away = noAway, logged = none) => {
    const moves = shiftSession(block, away, from, to, logged);
    if (!moves) throw new Error('expected the shift to fit');
    return { ...block, moves };
  };
  const [mon, tue, , thu, fri] = titles(titanBuild);

  it('pushes the next sessions along until one lands on a free day', () => {
    const block = shifted(titanBuild, '2026-11-30', '2026-12-01');
    expect(titles(block)).toEqual(['rest', mon, tue, thu, fri, 'rest']);
    expect(dayPlan(block, '2026-11-30', noAway)).toMatchObject({ kind: 'rest', movedTo: '2026-12-01' });
    expect(dayPlan(block, '2026-12-01', noAway)).toMatchObject({ kind: 'session', movedFrom: '2026-11-30' });
  });

  it('moves a session onto a free day without touching the others', () => {
    expect(titles(shifted(titanBuild, '2026-12-03', '2026-12-02'))).toEqual([mon, tue, thu, 'rest', fri, 'rest']);
  });

  it('pushes into Saturday but never Sunday', () => {
    expect(titles(shifted(titanBuild, '2026-12-03', '2026-12-04'))).toEqual([mon, tue, 'rest', 'rest', thu, fri]);
    const full = shifted(titanBuild, '2026-12-03', '2026-12-04');
    expect(shiftSession(full, noAway, '2026-12-01', '2026-12-04', none)).toBeNull();
  });

  it('shifts a moved session again, and moving it home clears the move', () => {
    const once = shifted(titanBuild, '2026-11-30', '2026-12-01');
    const twice = shifted(once, '2026-12-01', '2026-12-02');
    expect(titles(twice)).toEqual(['rest', 'rest', mon, tue, thu, fri]);
    expect(shiftSession(once, noAway, '2026-12-01', '2026-11-30', none)).toEqual([{ from: '2026-12-01', to: '2026-12-02' }]);
  });

  it('skips away days while pushing', () => {
    const away: Away[] = [{ id: 1, startDate: '2026-12-02', endDate: '2026-12-02', note: '' }];
    expect(titles(shifted(titanBuild, '2026-11-30', '2026-12-01', away), away)).toEqual(['rest', mon, 'away', tue, thu, fri]);
  });

  it('never targets an away day', () => {
    const away: Away[] = [{ id: 1, startDate: '2026-12-02', endDate: '2026-12-02', note: '' }];
    expect(shiftSession(titanBuild, away, '2026-11-30', '2026-12-02', none)).toBeNull();
    expect(shiftTargets(titanBuild, away, '2026-11-30', '2026-11-30', none)).not.toContain('2026-12-02');
  });

  it('keeps a move onto a day that was later marked away', () => {
    const away: Away[] = [{ id: 1, startDate: '2026-12-02', endDate: '2026-12-02', note: '' }];
    const block = shifted(shifted(titanBuild, '2026-11-30', '2026-12-02'), '2026-12-04', '2026-12-05', away);
    expect(block.moves).toContainEqual({ from: '2026-11-30', to: '2026-12-02' });
    expect(dayPlan(block, '2026-11-30', away).kind).toBe('rest');
  });

  it('never moves a session off a day with logged sets', () => {
    expect(shiftSession(titanBuild, noAway, '2026-11-30', '2026-12-01', new Set(['2026-11-30']))).toBeNull();
    expect(shiftSession(titanBuild, noAway, '2026-11-30', '2026-12-01', new Set(['2026-12-01']))).toBeNull();
  });

  it('keeps moves from other weeks', () => {
    const earlier = shifted(titanBuild, '2026-11-23', '2026-11-25');
    expect(shifted(earlier, '2026-11-30', '2026-12-01').moves).toContainEqual({ from: '2026-11-23', to: '2026-11-25' });
  });

  it('offers a logged session only later days up to today, this week', () => {
    expect(loggedShiftTargets(titanBuild, noAway, '2026-11-30', '2026-12-02', none)).toEqual(['2026-12-01', '2026-12-02']);
    expect(loggedShiftTargets(titanBuild, noAway, '2026-11-30', '2026-11-30', none)).toEqual([]);
    expect(loggedShiftTargets(titanBuild, noAway, '2026-11-30', '2026-12-07', none)).toEqual([]);
  });

  it('offers days from today to Saturday that fit', () => {
    expect(shiftTargets(titanBuild, noAway, '2026-11-30', '2026-12-01', none)).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(shiftTargets(titanBuild, noAway, '2026-12-02', '2026-11-30', none)).toEqual([]);
  });
});
