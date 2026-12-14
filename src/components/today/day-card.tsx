import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Button } from '@/components/ui/button';
import { Marker } from '@/components/ui/marker';
import { PressScale } from '@/components/ui/press-scale';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { formatDay, formatRange, type DayPlan } from '@/data/schedule';
import type { ExerciseTemplate } from '@/data/types';
import { useTheme } from '@/theme/theme-provider';
import { border, minTouch, space } from '@/theme/tokens';

const prescription = (exercise: ExerciseTemplate) =>
  `${exercise.sets} × ${exercise.repMin}–${exercise.repMax}${exercise.measure === 'seconds' ? ' s' : ''}`;

type Props = {
  plan: DayPlan;
  dateLabel: string;
  /** Shown on session days that can be logged: today and earlier, never the future. */
  onStart?: () => void;
  /** The session is finished, so it can't be started again. */
  done?: boolean;
  /** Opens the day's recap; only days that have started have one. */
  onSeeDay?: () => void;
};

/** What the selected day asks for: the session, a rest day, an away day or nothing at all. */
export const DayCard = ({ plan, dateLabel, onStart, done = false, onSeeDay }: Props) => {
  const { colors } = useTheme();

  const content = (() => {
    if (plan.kind === 'outside') {
      return <Text tone="muted">Outside the current block.</Text>;
    }
    if (plan.kind === 'away') {
      return (
        <View style={{ gap: space.xs }}>
          <Text variant="display" size="md">Away {formatRange(plan.away.startDate, plan.away.endDate)}</Text>
          {plan.away.note !== '' && <Text tone="muted">{plan.away.note}</Text>}
        </View>
      );
    }
    if (plan.kind === 'rest') {
      return (
        <View style={{ gap: space.xs }}>
          <Text variant="display" size="lg">Recovery</Text>
          <Text tone="muted">
            {plan.movedTo ? `Session moved to ${formatDay(plan.movedTo)}.` : 'Walk and rest. Aim for 10,000 steps.'}
          </Text>
        </View>
      );
    }
    const sets = plan.session.exercises.reduce((total, exercise) => total + exercise.sets, 0);
    return (
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Marker kind="strength" />
            <Text variant="label" tone="ink">Strength</Text>
          </View>
          <Text variant="label">{plan.movedFrom ? `From ${formatDay(plan.movedFrom)} · ` : ''}{sets} sets</Text>
        </View>
        <Text variant="display" size="lg">{plan.session.title}</Text>
        {plan.session.exercises.map((exercise) => (
          <View key={exercise.name}>
            <Rule />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: space.md }}>
              <Text style={{ flex: 1 }}>{exercise.name}</Text>
              <Text variant="bodyStrong" numeric>{prescription(exercise)}</Text>
            </View>
          </View>
        ))}
        <Rule />
        {onStart && (
          <View style={{ marginTop: space.sm }}>
            {done ? (
              <Button label={`${plan.session.title} done`} disabled onPress={onStart} />
            ) : (
              <Button label={`Start ${plan.session.title}`} forward onPress={onStart} />
            )}
          </View>
        )}
      </View>
    );
  })();

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: minTouch }}>
        <Text variant="label" style={{ color: colors.muted }}>{dateLabel}</Text>
        {onSeeDay && (
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`See the recap for ${dateLabel === 'Today' ? 'today' : dateLabel}`}
            onPress={onSeeDay}
            hitSlop={space.sm}
            style={{
              minHeight: 32,
              paddingHorizontal: space.md,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.sm,
              borderWidth: border.heavy,
              borderColor: colors.ink,
            }}>
            <Text variant="label" tone="ink">See day</Text>
            <Text variant="label" tone="ink">→</Text>
          </PressScale>
        )}
      </View>
      {/* Keyed by the caller on the date, so switching days fades the new day in. */}
      <Animated.View entering={FadeIn.duration(180)}>{content}</Animated.View>
    </View>
  );
};
