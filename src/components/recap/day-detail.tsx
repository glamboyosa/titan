import type { ReactNode } from 'react';
import { View } from 'react-native';

import { DayMarks } from '@/components/ui/day-marks';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { dayAttendance, type StrengthStatus } from '@/data/attendance';
import type { DaySet } from '@/data/db';
import { formatWeight } from '@/data/format';
import { blockOn, dayPlan } from '@/data/schedule';
import type { Away, Block, Evidence, EvidenceSource, LocalDate } from '@/data/types';
import { buildCatalog } from '@/data/volume';
import { space } from '@/theme/tokens';

const sourceNames: Record<EvidenceSource, string> = {
  log: 'Titan',
  garmin: 'Garmin',
  strava: 'Strava',
  gymmaster: 'GymMaster',
  manual: 'Ticked',
};

const kindNames: Record<Evidence['kind'], string> = { strength: 'Strength session', run: 'Run', visit: 'Gym check-in' };

const statusWords: Record<StrengthStatus, string> = {
  trained: 'Trained',
  visited: 'Gym visit, nothing logged',
  missed: 'Missed',
  planned: 'Planned',
  none: 'Nothing planned',
};

const activityDetail = (row: Omit<Evidence, 'date'>) =>
  [
    row.durationMin !== null && `${Math.round(row.durationMin)} min`,
    row.distanceKm !== null && `${Math.round(row.distanceKm * 10) / 10} km`,
  ]
    .filter(Boolean)
    .join(' · ');

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <View style={{ gap: space.sm }}>
    <Text variant="label" tone="ink">{title}</Text>
    {children}
  </View>
);

type Props = {
  date: LocalDate;
  today: LocalDate;
  blocks: Block[];
  away: Away[];
  sets: DaySet[];
  evidence: Omit<Evidence, 'date'>[];
};

/** One day as it happened: what was planned and whether it was met, every set, every synced activity. */
export const DayDetail = ({ date, today, blocks, away, sets, evidence }: Props) => {
  const block = blockOn(blocks, date);
  const plan = block ? dayPlan(block, date, away) : ({ kind: 'outside' } as const);
  const attendance = dayAttendance(plan, date, today, { setCount: sets.length, evidence: evidence.map((row) => row.kind) });
  const catalog = buildCatalog(blocks);

  const exercises = new Map<string, DaySet[]>();
  for (const set of sets) exercises.set(set.exercise, [...(exercises.get(set.exercise) ?? []), set]);

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {(attendance.strength !== 'none' || attendance.ran) && <DayMarks attendance={attendance} size={12} />}
        <Text variant="label" tone="ink" style={{ flex: 1 }}>
          {[
            statusWords[attendance.strength],
            attendance.ran && 'ran',
            plan.kind === 'session' && `${plan.session.title} planned`,
            plan.kind === 'away' && 'away',
            plan.kind === 'rest' && 'rest day',
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>

      {exercises.size > 0 && (
        <Section title="Sets">
          {[...exercises].map(([exercise, rows]) => {
            const seconds = catalog.get(exercise)?.measure === 'seconds';
            return (
              <View key={exercise}>
                <Rule />
                <View style={{ gap: space.xs, paddingVertical: space.sm }}>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
                    <Text variant="bodyStrong" style={{ flex: 1 }}>{exercise}</Text>
                    {/* Garmin can't tell arms apart, so its sets are marked and never set a PR. */}
                    {rows.some((row) => row.source === 'garmin') && <Text variant="label">Imported · Garmin</Text>}
                  </View>
                  {rows.map((row, index) => (
                    <View key={row.id} style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.md }}>
                      <Text variant="label" numeric style={{ width: 20 }}>{index + 1}</Text>
                      <Text numeric>
                        {row.weightKg > 0 ? `${formatWeight(row.weightKg)} kg × ` : '× '}
                        {row.reps}
                        {seconds ? ' s' : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            );
          })}
          <Rule />
        </Section>
      )}

      {evidence.length > 0 && (
        <Section title="Activities">
          {evidence.map((row) => (
            <View key={`${row.source}:${row.externalId}`}>
              <Rule />
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.md, paddingVertical: space.sm }}>
                <Text variant="label" tone="ink" style={{ width: 92 }}>{sourceNames[row.source]}</Text>
                <Text style={{ flex: 1 }}>
                  {kindNames[row.kind]}
                  {row.kind === 'run' && row.runType ? ` · ${row.runType}` : ''}
                </Text>
                <Text variant="label" numeric>{activityDetail(row)}</Text>
              </View>
            </View>
          ))}
          <Rule />
        </Section>
      )}
    </>
  );
};
