import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Platform, TextInput, View } from 'react-native';

import { BlockCalendar } from '@/components/plan/block-calendar';
import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Hatch } from '@/components/ui/hatch';
import { Marker } from '@/components/ui/marker';
import { PressScale } from '@/components/ui/press-scale';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { addAway, deleteAway, deleteBlock } from '@/data/db';
import { blockEnd, dayPlan, daysBetween, formatDay, formatRange, sessionsBetween, weekdayName } from '@/data/schedule';
import type { LocalDate } from '@/data/types';
import { useTraining } from '@/hooks/use-training';
import { useTheme } from '@/theme/theme-provider';
import { border, fonts, minTouch, space } from '@/theme/tokens';

const Legend = () => {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Marker kind="strength" />
        <Text variant="label">Strength</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={{ width: 22, height: 12, borderWidth: border.hairline, borderColor: colors.rule }}>
          <Hatch />
        </View>
        <Text variant="label">Deload, away</Text>
      </View>
    </View>
  );
};

/** Confirms on native; the web build is only used for checks, where window.confirm is enough. */
const confirmRemove = (message: string, onConfirm: () => void) => {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onConfirm();
    return;
  }
  Alert.alert(message, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: onConfirm },
  ]);
};

const RemoveButton = ({ label, onPress }: { label: string; onPress: () => void }) => {
  const { colors } = useTheme();
  const bar = { position: 'absolute' as const, width: 18, height: border.heavy, backgroundColor: colors.ink };
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{ width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center' }}>
      <View style={[bar, { transform: [{ rotate: '45deg' }] }]} />
      <View style={[bar, { transform: [{ rotate: '-45deg' }] }]} />
    </PressScale>
  );
};

const PlanScreen = () => {
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const { training, reload } = useTraining();
  const [picking, setPicking] = useState<{ start?: LocalDate; end?: LocalDate }>();
  const [note, setNote] = useState('');
  const [noteFocused, setNoteFocused] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!training?.block) return <Screen title="Plan" subtitle="" />;
  const { block: current, upcoming, blockFor, away, today } = training;
  // The calendar stops where the next block takes over; blocks start on Mondays, so whole weeks.
  const handover = upcoming.find((next) => next !== current && next.startDate <= blockEnd(current))?.startDate;
  const block = handover ? { ...current, weeks: daysBetween(current.startDate, handover) / 7 } : current;
  const todayPlan = dayPlan(block, today, away);

  const pickDay = (date: LocalDate) => {
    if (!picking?.start || picking.end) return setPicking({ start: date });
    setPicking(date < picking.start ? { start: date, end: picking.start } : { start: picking.start, end: date });
  };

  const save = async () => {
    if (!picking?.start || saving) return;
    setSaving(true);
    try {
      await addAway(db, { startDate: picking.start, endDate: picking.end ?? picking.start, note: note.trim() });
      setPicking(undefined);
      setNote('');
      await reload();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen
      eyebrow={todayPlan.kind === 'outside' ? undefined : `Week ${todayPlan.week} of ${block.weeks}`}
      title="Plan"
      subtitle={block.name}>
      <Legend />
      <BlockCalendar block={block} away={away} today={today} picking={picking} onPickDay={pickDay} />

      {upcoming.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Text variant="label" tone="ink">Up next</Text>
          {upcoming.map((next) => (
            <View key={next.id}>
              <Rule />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text variant="display" size="sm">{next.name}</Text>
                  <Text tone="muted">
                    Starts {formatDay(next.startDate)} · {next.weeks} weeks
                  </Text>
                </View>
                {/* Only a block that hasn't started can be removed, so no logged session loses its plan. */}
                <RemoveButton
                  label={`Remove ${next.name}`}
                  onPress={() => confirmRemove(`Remove ${next.name}?`, () => deleteBlock(db, next.id).then(reload))}
                />
              </View>
            </View>
          ))}
          <Rule />
        </View>
      )}

      <View style={{ gap: space.sm }}>
        <Text variant="label" tone="ink">Away</Text>
        {away.length === 0 && !picking && <Text tone="muted">No trips planned. Away days skip their sessions.</Text>}
        {away.map((entry) => (
          <View key={entry.id}>
            <Rule />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="display" size="sm">{formatRange(entry.startDate, entry.endDate)}</Text>
                <Text tone="muted">
                  {weekdayName(entry.startDate)} to {weekdayName(entry.endDate)}
                  {entry.note !== '' ? ` · ${entry.note}` : ''}
                </Text>
              </View>
              <Text variant="label">{sessionsBetween(blockFor, entry.startDate, entry.endDate)} skipped</Text>
              <RemoveButton
                label={`Remove away dates ${formatRange(entry.startDate, entry.endDate)}`}
                onPress={() =>
                  confirmRemove(`Remove away dates ${formatRange(entry.startDate, entry.endDate)}?`, () =>
                    deleteAway(db, entry.id).then(reload),
                  )
                }
              />
            </View>
          </View>
        ))}
        {away.length > 0 && <Rule />}
      </View>

      {picking ? (
        <View style={{ gap: space.md }}>
          <Text variant="label" tone="ink" accessibilityLiveRegion="polite">
            {!picking.start
              ? 'Tap the first day away'
              : picking.end
                ? `Away ${formatRange(picking.start, picking.end)}`
                : `${formatRange(picking.start, picking.start)} · tap the last day, or save for one day`}
          </Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Note (optional)"
            accessibilityLabel="Away note"
            placeholderTextColor={colors.muted}
            returnKeyType="done"
            onFocus={() => setNoteFocused(true)}
            onBlur={() => setNoteFocused(false)}
            style={{
              minHeight: minTouch + 4,
              paddingHorizontal: space.md,
              borderWidth: border.heavy,
              // The border is the focus ring (muted to ink), so the browser's own outline is switched off.
              borderColor: noteFocused ? colors.ink : colors.muted,
              outlineWidth: 0,
              color: colors.ink,
              fontFamily: fonts.body,
              fontSize: 16,
            }}
          />
          <Button label="Save away dates" disabled={!picking.start || saving} onPress={save} />
          <Button
            label="Cancel"
            variant="secondary"
            onPress={() => {
              setPicking(undefined);
              setNote('');
            }}
          />
        </View>
      ) : (
        <Button label="+ Add away dates" variant="secondary" onPress={() => setPicking({})} />
      )}

      <Button label="+ New block" variant="secondary" onPress={() => router.push('/new-block')} />
      <Button label="Recap" variant="secondary" forward onPress={() => router.push('/recap')} />
    </Screen>
  );
};

export default PlanScreen;
