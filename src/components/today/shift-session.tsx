import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { listSetCountsBetween, saveMoves } from '@/data/db';
import { addDays, dayOfMonth, formatDay, shiftSession, shiftTargets, startOfWeek, weekdayName } from '@/data/schedule';
import type { Away, Block, LocalDate } from '@/data/types';
import { useTheme } from '@/theme/theme-provider';
import { border, minTouch, space } from '@/theme/tokens';

type Props = {
  block: Block;
  away: Away[];
  /** The session day to shift. */
  day: LocalDate;
  today: LocalDate;
  onShifted: (to: LocalDate) => void;
};

/** Moves the day's session to a later day this week, pushing the sessions after it along. */
export const ShiftSession = ({ block, away, day, today, onShifted }: Props) => {
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [logged, setLogged] = useState<Set<LocalDate>>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const weekStart = startOfWeek(day);
    listSetCountsBetween(db, weekStart, addDays(weekStart, 6)).then((rows) => setLogged(new Set(rows.map((row) => row.date))));
  }, [db, day]);

  if (!logged) return null;
  const targets = shiftTargets(block, away, day, today, logged);
  if (targets.length === 0) return null;

  const shift = async (to: LocalDate) => {
    const moves = shiftSession(block, away, day, to, logged);
    if (saving || !moves) return;
    setSaving(true);
    try {
      await saveMoves(db, block, moves);
      onShifted(to);
    } finally {
      setSaving(false);
    }
  };

  if (!open) return <Button label="Move to another day" variant="secondary" onPress={() => setOpen(true)} />;

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: minTouch }}>
        <Text variant="label" tone="ink">Move to</Text>
        <PressScale accessibilityRole="button" onPress={() => setOpen(false)} hitSlop={space.sm} style={{ minHeight: minTouch, justifyContent: 'center' }}>
          <Text variant="label" tone="ink">Cancel</Text>
        </PressScale>
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {targets.map((date) => (
          <PressScale
            key={date}
            accessibilityRole="button"
            accessibilityLabel={`Move to ${date === today ? 'today' : formatDay(date)}`}
            disabled={saving}
            onPress={() => shift(date)}
            style={{
              flex: 1,
              minHeight: 64,
              alignItems: 'center',
              justifyContent: 'center',
              gap: space.xs,
              borderWidth: border.heavy,
              borderColor: colors.ink,
            }}>
            <Text variant="label" tone="ink">{weekdayName(date)}</Text>
            <Text variant="display" size="sm">{dayOfMonth(date)}</Text>
          </PressScale>
        ))}
      </View>
    </View>
  );
};
