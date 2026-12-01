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

type DayProps = { date: LocalDate; today: LocalDate; blocks: Block[]; away: Away[]; sets: DaySet[]; evidence: Omit<Evidence, 'date'>[] };

/** What was planned and whether it was met, with the day's marks. */
export const DayStatus = ({ date, today, blocks, away, sets, evidence }: DayProps) => {
  const block = blockOn(blocks, date);
  const plan = block ? dayPlan(block, date, away) : ({ kind: 'outside' } as const);
  const attendance = dayAttendance(plan, date, today, { setCount: sets.length, evidence: evidence.map((row) => row.kind) });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      {(attendance.strength !== 'none' || attendance.ran || attendance.walked) && <DayMarks attendance={attendance} size={12} />}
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
  );
};

/** One tile per kind of activity the day's sources recorded. */
export const DayActivities = ({ evidence }: { evidence: Omit<Evidence, 'date'>[] }) => {
  const { colors } = useTheme();
  const activities = summarizeActivities(evidence);
  if (activities.length === 0) return null;
  return (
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
  );
};

/** A set as `60×8`, `×12` without weight, or `×30s` for a hold. */
const setText = (set: DaySet, seconds: boolean) => `${set.weightKg > 0 ? formatWeight(set.weightKg) : ''}×${set.reps}${seconds ? 's' : ''}`;

/** The same set in words, for screen readers. */
const setWords = (set: DaySet, index: number, seconds: boolean) =>
  [`set ${index + 1}`, set.weightKg > 0 && `${formatWeight(set.weightKg)} kilograms`, `${set.reps} ${seconds ? 'seconds' : 'reps'}`]
    .filter(Boolean)
    .join(', ');

/** Every set of the day, one row per exercise, its sets on one line in the order they were done. */
export const DaySets = ({ blocks, sets }: { blocks: Block[]; sets: DaySet[] }) => {
  if (sets.length === 0) return null;
  const catalog = buildCatalog(blocks);
  const exercises = new Map<string, DaySet[]>();
  for (const set of sets) exercises.set(set.exercise, [...(exercises.get(set.exercise) ?? []), set]);

  return (
    <Section title="Sets · kg × reps">
      {[...exercises].map(([exercise, rows]) => {
        const seconds = catalog.get(exercise)?.measure === 'seconds';
        return (
          <View key={exercise}>
            <Rule />
            <View style={{ gap: space.xs, paddingVertical: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
                <Text variant="bodyStrong" style={{ flex: 1 }}>{exercise}</Text>
                {/* Garmin can't tell arms apart, so its sets are marked and never set a PR. */}
                <Text variant="label">{rows.some((row) => row.source === 'garmin') ? 'Imported · Garmin · ' : ''}{rows.length} {rows.length === 1 ? 'set' : 'sets'}</Text>
              </View>
              <Text numeric tone="muted" accessibilityLabel={rows.map((row, index) => setWords(row, index, seconds)).join('; ')}>
                {rows.map((row) => setText(row, seconds)).join('  ·  ')}
              </Text>
            </View>
          </View>
        );
      })}
      <Rule />
    </Section>
  );
};
