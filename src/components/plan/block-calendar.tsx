import { View } from 'react-native';

import { DayMarks } from '@/components/ui/day-marks';
import { Hatch } from '@/components/ui/hatch';
import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { addDays, dayOfMonth, dayPlan, formatDay } from '@/data/schedule';
import { attendanceWords, dayAttendance, pendingAttendance, type DayProof } from '@/data/attendance';
import type { Away, Block, LocalDate } from '@/data/types';
import { useTheme } from '@/theme/theme-provider';
import { border, space } from '@/theme/tokens';

const weekLabelWidth = 40;
const dayLetters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

type Props = {
  block: Block;
  away: Away[];
  today: LocalDate;
  /** Undefined while loading: past days then show as planned rather than missed. */
  proof: Map<LocalDate, DayProof> | undefined;
  /** Days picked while adding away dates. While this is set, a tap picks a day instead of opening it. */
  picking?: { start?: LocalDate; end?: LocalDate };
  onPickDay: (date: LocalDate) => void;
  /** Opens the recap of a day that has started: today or earlier. */
  onOpenDay: (date: LocalDate) => void;
};

/** Every week of the block as a row. Deload weeks and away days are hatched. */
export const BlockCalendar = ({ block, away, today, proof, picking, onPickDay, onOpenDay }: Props) => {
  const { colors } = useTheme();
  const picked = (date: LocalDate) =>
    picking?.start !== undefined && date >= picking.start && date <= (picking.end ?? picking.start);

  return (
    <View>
      <View style={{ flexDirection: 'row', paddingLeft: weekLabelWidth, paddingBottom: space.xs, borderBottomWidth: border.heavy, borderColor: colors.ink }}>
        {dayLetters.map((letter, index) => (
          <Text key={index} variant="label" style={{ flex: 1, textAlign: 'center' }}>
            {letter}
          </Text>
        ))}
      </View>
      {Array.from({ length: block.weeks }, (_, weekIndex) => {
        const weekStart = addDays(block.startDate, weekIndex * 7);
        const firstDay = dayPlan(block, weekStart, []);
        const deload = firstDay.kind !== 'outside' && firstDay.kind !== 'away' && firstDay.phase.deload;
        return (
          <View key={weekStart} style={{ flexDirection: 'row', borderBottomWidth: border.hairline, borderColor: colors.rule }}>
            <View style={{ width: weekLabelWidth, justifyContent: 'center' }}>
              {deload && <Hatch />}
              <Text variant="display" size="sm" style={{ fontSize: 18, lineHeight: 20 }}>W{weekIndex + 1}</Text>
              {deload && <Text variant="label" style={{ fontSize: 9, lineHeight: 11 }}>DL</Text>}
            </View>
            {Array.from({ length: 7 }, (__, dayIndex) => {
              const date = addDays(weekStart, dayIndex);
              const plan = dayPlan(block, date, away);
              const attendance = proof ? dayAttendance(plan, date, today, proof.get(date)) : pendingAttendance(plan);
              const isToday = date === today;
              const isPicked = picked(date);
              // Future days have nothing to recap, so outside picking they read as plain text.
              const opens = !picking && date <= today;
              return (
                <PressScale
                  key={date}
                  disabled={!picking && !opens}
                  accessibilityRole={picking || opens ? 'button' : 'text'}
                  accessibilityHint={opens ? 'Opens the day’s recap' : undefined}
                  accessibilityLabel={[
                    formatDay(date),
                    isToday && 'today',
                    plan.kind === 'session' && plan.session.title,
                    plan.kind === 'away' && 'away',
                    attendanceWords(attendance),
                    deload && 'deload',
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  accessibilityState={picking ? { selected: isPicked } : undefined}
                  onPress={() => (picking ? onPickDay(date) : onOpenDay(date))}
                  style={{
                    flex: 1,
                    height: 48,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 3,
                    borderLeftWidth: border.hairline,
                    borderColor: colors.rule,
                    backgroundColor: isPicked ? colors.ink : 'transparent',
                  }}>
                  {(deload || plan.kind === 'away') && !isPicked && <Hatch />}
                  <Text
                    variant="bodyStrong"
                    numeric
                    style={{ color: isPicked ? colors.paper : date < today ? colors.muted : colors.ink }}>
                    {dayOfMonth(date)}
                  </Text>
                  <DayMarks attendance={attendance} size={7} inverted={isPicked} />
                  {isToday && (
                    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderWidth: border.heavy, borderColor: colors.ink }} />
                  )}
                </PressScale>
              );
            })}
          </View>
        );
      })}
    </View>
  );
};
