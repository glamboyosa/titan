import type { ReactNode } from 'react';
import { View } from 'react-native';

import { DayMarks } from '@/components/ui/day-marks';
import { Rule } from '@/components/ui/rule';
import { Stat, StatGrid } from '@/components/ui/stat';
import { Text } from '@/components/ui/text';
import { summarizeActivities } from '@/data/activities';
import { dayAttendance, type StrengthStatus } from '@/data/attendance';
import type { DaySet } from '@/data/db';
import { formatWeight } from '@/data/format';
import { blockOn, dayPlan } from '@/data/schedule';
import type { Away, Block, Evidence, LocalDate } from '@/data/types';
import { buildCatalog } from '@/data/volume';
import { useTheme } from '@/theme/theme-provider';
import { border, space } from '@/theme/tokens';

const statusWords: Record<StrengthStatus, string> = {
  trained: 'Trained',
  visited: 'Gym visit, nothing logged',
  missed: 'Missed',
  planned: 'Planned',
  none: 'Nothing planned',
};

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
  /** The shared image: just the sets, without the day's status line and activities. */
  setsOnly?: boolean;
};

/** One day as it happened: what was planned and whether it was met, every set, and the synced activities. */
export const DayDetail = ({ date, today, blocks, away, sets, evidence, setsOnly }: Props) => {
  const block = blockOn(blocks, date);
  const plan = block ? dayPlan(block, date, away) : ({ kind: 'outside' } as const);
  const attendance = dayAttendance(plan, date, today, { setCount: sets.length, evidence: evidence.map((row) => row.kind) });
  const catalog = buildCatalog(blocks);
  const { colors } = useTheme();
  const activities = setsOnly ? [] : summarizeActivities(evidence);

  const exercises = new Map<string, DaySet[]>();
  for (const set of sets) exercises.set(set.exercise, [...(exercises.get(set.exercise) ?? []), set]);

  return (
    <>
      {!setsOnly && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          {(attendance.strength !== 'none' || attendance.ran) && <DayMarks attendance={attendance} size={12} />}
          <Text variant="label" tone="ink" style={{ flex: 1 }}>
            {[
              statusWords[attendance.strength],
              attendance.ran && 'ran',
              attendance.walked && 'walked',
              plan.kind === 'session' && `${plan.session.title} planned`,
              plan.kind === 'away' && 'away',
              plan.kind === 'rest' && 'rest day',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
      )}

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

      {activities.length > 0 && (
        <Section title="Activities">
          <StatGrid>
            {activities.map((activity) => (
              <Stat key={activity.kind} label={activity.label} value={activity.value} unit={activity.unit} />
            ))}
            {/* An empty cell closes the grid when a row has one tile. */}
            {activities.length % 2 === 1 && (
              <View style={{ width: '50%', borderRightWidth: border.heavy, borderBottomWidth: border.heavy, borderColor: colors.ink }} />
            )}
          </StatGrid>
        </Section>
      )}
    </>
  );
};
