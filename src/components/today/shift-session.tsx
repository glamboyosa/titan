import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { countTitanSetsOn, listSetCountsBetween, saveMoves, saveMovesWithSets } from '@/data/db';
import { addDays, dayOfMonth, formatDay, loggedShiftTargets, shiftSession, shiftTargets, startOfWeek, weekdayName } from '@/data/schedule';
import type { Away, Block, LocalDate } from '@/data/types';
import { onSynced, syncSettled } from '@/hooks/use-sync';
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

/**
 * Moves the day's session to another day this week, pushing the sessions after it along. Sets
 * already logged in Titan go with it.
 */
export const ShiftSession = ({ block, away, day, today, onShifted }: Props) => {
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [week, setWeek] = useState<{ logged: Set<LocalDate>; hasSets: boolean }>();
  const [saving, setSaving] = useState(false);

  const loadWeek = useCallback(() => {
    const weekStart = startOfWeek(day);
    Promise.all([listSetCountsBetween(db, weekStart, addDays(weekStart, 6)), countTitanSetsOn(db, day)]).then(([rows, count]) => {
      const hasSets = count > 0;
      // The day's own sets don't hold the session there, since they move with it.
      setWeek({ hasSets, logged: new Set(rows.map((row) => row.date).filter((date) => !hasSets || date !== day)) });
    });
  }, [db, day]);

  // Sets change in a session, and when a sync brings them from the other phone.
  useFocusEffect(loadWeek);
  useEffect(() => onSynced(loadWeek), [loadWeek]);

  if (!week) return null;
  const { logged, hasSets } = week;
  const targets = (hasSets ? loggedShiftTargets : shiftTargets)(block, away, day, today, logged);
  if (targets.length === 0) return null;

  const shift = async (to: LocalDate) => {
    const moves = shiftSession(block, away, day, to, logged);
    if (saving || !moves) return;
    setSaving(true);
    try {
      // A sync writes in a transaction on this same connection, which the move's would break.
      await syncSettled();
      await (hasSets ? saveMovesWithSets(db, block, moves, day, to) : saveMoves(db, block, moves));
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
