import type { ReactNode } from 'react';
import { View } from 'react-native';

import type { BlockDraft } from '@/ai/validate-block';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { addDays, formatDay, weekdayName } from '@/data/schedule';
import type { ExerciseTemplate } from '@/data/types';
import { useTheme } from '@/theme/theme-provider';
import { border, space } from '@/theme/tokens';

const span = (from: number, to: number) => (from === to ? `${from}` : `${from}–${to}`);

const target = (exercise: ExerciseTemplate) =>
  `${exercise.sets} × ${span(exercise.repMin, exercise.repMax)}${exercise.measure === 'seconds' ? ' s' : ''}`;

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <View style={{ gap: space.sm }}>
    <Text variant="label" tone="ink">
      {title}
    </Text>
    {children}
  </View>
);

/** A generated block laid out for review before it is accepted. */
export const BlockPreview = ({ block }: { block: BlockDraft }) => {
  const { colors } = useTheme();
  const sessions = [...block.sessions].sort((a, b) => a.weekday - b.weekday);
  return (
    <View style={{ gap: space.lg, borderTopWidth: border.heavy, borderColor: colors.ink, paddingTop: space.lg }}>
      <View style={{ gap: space.xs }}>
        <Text variant="label">Preview</Text>
        <Text variant="display" size="lg">
          {block.name}
        </Text>
        <Text tone="muted">
          {block.weeks} weeks from {formatDay(block.startDate)}
        </Text>
      </View>

      <Section title="Phases">
        {block.phases.map((phase) => (
          <View key={phase.fromWeek} style={{ flexDirection: 'row', gap: space.md }}>
            <Text variant="label" tone="ink" numeric style={{ width: 64, paddingTop: 3 }}>
              Wk {span(phase.fromWeek, phase.toWeek)}
            </Text>
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="bodyStrong">
                {span(phase.rirMin, phase.rirMax)} RIR{phase.deload ? ' · Deload' : ''}
              </Text>
              {phase.note !== '' && <Text tone="muted">{phase.note}</Text>}
            </View>
          </View>
        ))}
      </Section>

      {sessions.map((session) => (
        <Section
          key={session.weekday}
          title={`${weekdayName(addDays(block.startDate, session.weekday - 1))} · ${session.title}`}>
          {session.exercises.map((exercise, index) => (
            <View key={`${exercise.name}-${index}`}>
              {index > 0 && <Rule />}
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.md, paddingVertical: space.sm }}>
                <Text style={{ flex: 1 }}>{exercise.name}</Text>
                <Text variant="label" numeric>
                  {target(exercise)}
                </Text>
              </View>
            </View>
          ))}
        </Section>
      ))}

      {block.runTargets.length > 0 && (
        <Section title="Runs each week">
          {block.runTargets.map((run, index) => (
            <View
              key={`${run.type}-${index}`}
              style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <Text style={{ textTransform: 'capitalize' }}>{run.type}</Text>
              <Text variant="label" numeric>
                {span(run.minMinutes, run.maxMinutes)} min
              </Text>
            </View>
          ))}
        </Section>
      )}
    </View>
  );
};
