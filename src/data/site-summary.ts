import type { SQLiteDatabase } from 'expo-sqlite';

import { dayAttendance, proofByDate, sessionDone } from '@/data/attendance';
import { listAway, listBlocks, listEvidenceKindsBetween, listSetCountsBetween, listSetsBetween, listStepsBetween, listTitanSetCountsBetween } from '@/data/db';
import { addDays, blockOn, dayPlan, toLocalDate } from '@/data/schedule';
import type { LocalDate } from '@/data/types';
import { buildCatalog, totalVolume } from '@/data/volume';

/** What the website's homepage shows from Titan. GBS checks this shape in `src/server/titan.ts`. */
export type SiteSummary = {
  version: 1;
  generatedAt: string;
  timeZone: string;
  latestSession: { id: string; date: LocalDate; name: string; sets: number; volumeKg: number; completedAt: string } | null;
  days: { date: LocalDate; strength: boolean; run: boolean; walk: boolean; steps: number | null }[];
};

const stripDays = 14;
// How far back to look for the last finished session.
const sessionLookbackDays = 90;
// GBS refuses longer names; block titles are typed by the user.
const maxNameLength = 80;

/**
 * Builds the homepage summary from the history on this phone. A day counts as strength training by
 * the same rule as Today and the recap: logged sets or a recorded strength session, never a plan or
 * a gym check-in alone. The latest session is the last one finished by Titan's rule (`sessionDone`:
 * every planned set logged in Titan), so a session in progress or left half done isn't shown.
 */
export const buildSiteSummary = async (db: SQLiteDatabase, now: Date, timeZone: string): Promise<SiteSummary> => {
  const today = toLocalDate(now);
  const from = addDays(today, 1 - stripDays);
  const [blocks, away, setCounts, evidence, titanCounts, steps] = await Promise.all([
    listBlocks(db),
    listAway(db),
    listSetCountsBetween(db, from, today),
    listEvidenceKindsBetween(db, from, today),
    listTitanSetCountsBetween(db, addDays(today, -sessionLookbackDays), today),
    listStepsBetween(db, from, today),
  ]);
  const stepsByDate = new Map(steps.map((day) => [day.date, day.steps]));
  const proof = proofByDate(setCounts, evidence);

  const days = Array.from({ length: stripDays }, (_, index) => {
    const date = addDays(from, index);
    const block = blockOn(blocks, date);
    const attendance = dayAttendance(block ? dayPlan(block, date, away) : { kind: 'outside' }, date, today, proof.get(date));
    return { date, strength: attendance.strength === 'trained', run: attendance.ran, walk: attendance.walked, steps: stepsByDate.get(date) ?? null };
  });

  let latestSession: SiteSummary['latestSession'] = null;
  for (const { date, count } of titanCounts) {
    const block = blockOn(blocks, date);
    const plan = block ? dayPlan(block, date, away) : null;
    if (!plan || plan.kind !== 'session' || !sessionDone(plan, count)) continue;
    const sets = (await listSetsBetween(db, date, date)).filter((set) => set.source === 'titan');
    latestSession = {
      id: `titan-${date}`,
      date,
      name: plan.session.title.slice(0, maxNameLength),
      sets: sets.length,
      volumeKg: Math.round(totalVolume(sets, buildCatalog(blocks))),
      // Sets come back in order of completion, so the last one closes the session.
      completedAt: new Date(sets[sets.length - 1].completedAt).toISOString(),
    };
    break;
  }

  return { version: 1, generatedAt: now.toISOString(), timeZone, latestSession, days };
};
