import { useState } from 'react';
import { View } from 'react-native';

import { WeekSweep } from '@/components/brand/week-sweep';
import { DayMarks } from '@/components/ui/day-marks';
import { Hatch } from '@/components/ui/hatch';
import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { addDays, dayOfMonth, dayPlan, formatDay, formatRange, startOfWeek, weekdayName } from '@/data/schedule';
import { attendanceWords, dayAttendance, isWeekOnPlan, pendingAttendance, type DayProof } from '@/data/attendance';
import type { Away, Block, LocalDate } from '@/data/types';
import { useTheme } from '@/theme/theme-provider';
import { border, minTouch, space } from '@/theme/tokens';

type Props = {
  block: Block;
  away: Away[];
  weekStart: LocalDate;
  today: LocalDate;
  selected: LocalDate;
  /** Undefined while loading: past days then show as planned rather than missed. */
  proof: Map<LocalDate, DayProof> | undefined;
  onSelect: (date: LocalDate) => void;
  onShiftWeek: (weeks: number) => void;
};

/** Seven-day strip for the selected week. Session days carry a square; away days are hatched. */
export const WeekStrip = ({ block, away, weekStart, today, selected, onSelect, onShiftWeek, proof }: Props) => {
  const { colors } = useTheme();
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const weekPlan = dayPlan(block, weekStart, []);
  const weekLabel = weekPlan.kind === 'outside' ? 'Week' : `Week ${weekPlan.week}`;
  const week = days.map((date) => {
    const plan = dayPlan(block, date, away);
    return { date, plan, attendance: proof ? dayAttendance(plan, date, today, proof.get(date)) : pendingAttendance(plan) };
  });
  const onPlan = proof !== undefined && isWeekOnPlan(week);

  // Celebrate the moment a week goes on plan while you watch (back from a session, or after a sync),
  // not every time an already-complete week loads.
  const [seen, setSeen] = useState<{ weekStart: LocalDate; onPlan: boolean }>();
  const [sweep, setSweep] = useState<{ weekStart: LocalDate; count: number }>();
  if (proof !== undefined && (seen?.weekStart !== weekStart || seen.onPlan !== onPlan)) {
    setSeen({ weekStart, onPlan });
    if (onPlan && seen?.weekStart === weekStart && !seen.onPlan) setSweep({ weekStart, count: (sweep?.count ?? 0) + 1 });
  }

  const arrow = (label: string, weeks: number) => (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={weeks < 0 ? 'Previous week' : 'Next week'}
      onPress={() => onShiftWeek(weeks)}
      style={{ width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center', borderWidth: border.heavy, borderColor: colors.ink }}>
      <Text variant="display" size="sm">
        {label}
      </Text>
    </PressScale>
  );

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="label" tone="ink">
          {weekStart === startOfWeek(today) ? 'This week' : weekLabel} · {formatRange(days[0], days[6])}
        </Text>
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          {arrow('←', -1)}
          {arrow('→', 1)}
        </View>
      </View>
      <View style={{ flexDirection: 'row', borderTopWidth: border.heavy, borderBottomWidth: border.hairline, borderColor: colors.ink }}>
        {week.map(({ date, plan, attendance }) => {
          const isSelected = date === selected;
          return (
            <PressScale
              key={date}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={[
                formatDay(date),
                date === today && 'today',
                plan.kind === 'session' && plan.session.title,
                plan.kind === 'away' && 'away',
                attendanceWords(attendance),
              ]
                .filter(Boolean)
                .join(', ')}
              onPress={() => onSelect(date)}
              style={{
                flex: 1,
                minHeight: 76,
                alignItems: 'center',
                justifyContent: 'center',
                gap: space.xs,
                borderWidth: isSelected ? border.heavy : 0,
                borderColor: colors.ink,
              }}>
              {plan.kind === 'away' && <Hatch />}
              <Text variant="label">{weekdayName(date).charAt(0)}</Text>
              <Text variant="display" size="sm" tone={date < today && !isSelected ? 'muted' : 'ink'}>
                {dayOfMonth(date)}
              </Text>
              <DayMarks attendance={attendance} />
              {date === today && (
                <View style={{ position: 'absolute', bottom: 0, left: space.sm, right: space.sm, height: border.heavy * 2, backgroundColor: colors.accent }} />
              )}
            </PressScale>
          );
        })}
        {onPlan && sweep?.weekStart === weekStart && <WeekSweep key={sweep.count} top={-border.heavy} height={border.heavy * 2} />}
      </View>
    </View>
  );
};
