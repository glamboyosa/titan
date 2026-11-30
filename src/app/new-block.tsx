import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { generateBlock } from '@/ai/generate-block';
import type { BlockDraft } from '@/ai/validate-block';
import { BlockPreview } from '@/components/plan/block-preview';
import { Button } from '@/components/ui/button';
import { PressScale } from '@/components/ui/press-scale';
import { Rule } from '@/components/ui/rule';
import { Stepper } from '@/components/ui/stepper';
import { Text } from '@/components/ui/text';
import { activateBlock } from '@/data/db';
import { addDays, formatDay, startOfWeek, toLocalDate } from '@/data/schedule';
import type { LocalDate } from '@/data/types';
import { useTheme } from '@/theme/theme-provider';
import { border, fonts, minTouch, space } from '@/theme/tokens';

type Status =
  | { kind: 'idle' }
  | { kind: 'generating'; block?: BlockDraft }
  | { kind: 'saving'; block: BlockDraft }
  | { kind: 'preview'; block: BlockDraft }
  | { kind: 'error'; message: string; block?: BlockDraft };

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong');

/** A chevron drawn from two bars, matching the stepper's drawn − and +. */
const Chevron = ({ direction }: { direction: 'back' | 'forward' }) => {
  const { colors } = useTheme();
  const sign = direction === 'back' ? 1 : -1;
  const bar = { position: 'absolute' as const, width: 12, height: 3, backgroundColor: colors.ink };
  return (
    <>
      <View style={[bar, { transform: [{ translateY: -4 }, { rotate: `${sign * -45}deg` }] }]} />
      <View style={[bar, { transform: [{ translateY: 4 }, { rotate: `${sign * 45}deg` }] }]} />
    </>
  );
};

/** Moves the start date a week at a time, so it is always a Monday. */
type StartPickerProps = { value: LocalDate; earliest: LocalDate; onChange: (date: LocalDate) => void };

const StartPicker = ({ value, earliest, onChange }: StartPickerProps) => {
  const { colors } = useTheme();
  const control = (weeks: number) => {
    const disabled = weeks < 0 && value <= earliest;
    return (
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={weeks < 0 ? 'Start a week earlier' : 'Start a week later'}
        disabled={disabled}
        onPress={() => onChange(addDays(value, weeks * 7))}
        style={{
          width: minTouch + 12,
          height: minTouch + 12,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: border.heavy,
          borderColor: colors.ink,
          opacity: disabled ? 0.3 : 1,
        }}>
        <Chevron direction={weeks < 0 ? 'back' : 'forward'} />
      </PressScale>
    );
  };
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label">Starts</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {control(-1)}
        <Text variant="display" size="md" style={{ flex: 1, textAlign: 'center' }} accessibilityLiveRegion="polite">
          {formatDay(value)}
        </Text>
        {control(1)}
      </View>
    </View>
  );
};

const NewBlockSheet = () => {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [thisMonday] = useState(() => startOfWeek(toLocalDate(new Date())));
  const [request, setRequest] = useState('');
  const [requestFocused, setRequestFocused] = useState(false);
  const [startDate, setStartDate] = useState(addDays(thisMonday, 7));
  const [weeks, setWeeks] = useState(8);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const busy = status.kind === 'generating' || status.kind === 'saving';
  // A regenerate that fails keeps the last good preview, so it can still be accepted.
  const block = status.kind === 'idle' ? undefined : status.block;

  const generate = async () => {
    if (busy || request.trim() === '') return;
    setStatus({ kind: 'generating', block });
    try {
      setStatus({ kind: 'preview', block: await generateBlock({ request, startDate, weeks }) });
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error), block });
    }
  };

  const accept = async (draft: BlockDraft) => {
    setStatus({ kind: 'saving', block: draft });
    try {
      await activateBlock(db, { id: randomUUID(), ...draft });
      router.back();
    } catch (error) {
      setStatus({ kind: 'error', message: `Couldn't save the block: ${errorMessage(error)}`, block: draft });
    }
  };

  // A preview is for the dates it was generated with, so changing them means generating again.
  const changeDates = (change: () => void) => {
    change();
    setStatus({ kind: 'idle' });
  };

  const generateLabel =
    status.kind === 'generating'
      ? 'Generating…'
      : status.kind === 'error' && !status.block
        ? 'Try again'
        : block
          ? 'Regenerate'
          : 'Generate';

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      style={{ backgroundColor: colors.paper }}
      contentContainerStyle={{
        paddingTop: space.xl,
        paddingHorizontal: space.lg,
        paddingBottom: insets.bottom + space.xxl,
        gap: space.lg,
      }}>
      <Text variant="display" size="xl" accessibilityRole="header">
        New block
      </Text>
      <Rule weight="heavy" />

      <View style={{ gap: space.xs }}>
        <Text variant="label">What do you want to train?</Text>
        <TextInput
          value={request}
          onChangeText={setRequest}
          multiline
          editable={!busy}
          accessibilityLabel="What do you want to train?"
          placeholder="Bigger arms and shoulders, same four days, keep my runs"
          placeholderTextColor={colors.muted}
          onFocus={() => setRequestFocused(true)}
          onBlur={() => setRequestFocused(false)}
          textAlignVertical="top"
          style={{
            minHeight: 120,
            padding: space.md,
            borderWidth: border.heavy,
            // The border is the focus ring (muted to ink), so the browser's own outline is switched off.
            borderColor: requestFocused ? colors.ink : colors.muted,
            outlineWidth: 0,
            color: colors.ink,
            fontFamily: fonts.body,
            // 16 keeps iOS Safari from zooming the page when the field takes focus.
            fontSize: 16,
            lineHeight: 22,
          }}
        />
      </View>
      {/* A request in flight already has its dates, so they can't change under it. */}
      <View style={{ gap: space.lg, opacity: busy ? 0.4 : 1, pointerEvents: busy ? 'none' : 'auto' }}>
        <StartPicker
          value={startDate}
          earliest={thisMonday}
          onChange={(date) => changeDates(() => setStartDate(date))}
        />
        <Stepper
          label="Weeks"
          value={weeks}
          step={1}
          min={1}
          max={16}
          onChange={(value) => changeDates(() => setWeeks(value))}
        />
      </View>

      <Button
        label={generateLabel}
        variant={block ? 'secondary' : 'primary'}
        disabled={busy || request.trim() === ''}
        onPress={generate}
      />
      {status.kind === 'error' && (
        <View
          accessibilityLiveRegion="polite"
          style={{ borderLeftWidth: border.heavy * 2, borderColor: colors.accent, paddingLeft: space.md, gap: space.xs }}>
          <Text variant="label" tone="ink">
            Didn&apos;t work
          </Text>
          <Text>{status.message}</Text>
        </View>
      )}

      {block && (
        <>
          <BlockPreview block={block} />
          <Button
            label={status.kind === 'saving' ? 'Saving…' : 'Accept'}
            forward={status.kind !== 'saving'}
            disabled={busy}
            onPress={() => accept(block)}
          />
        </>
      )}
      <Button label="Cancel" variant="secondary" disabled={status.kind === 'saving'} onPress={() => router.back()} />
    </ScrollView>
  );
};

export default NewBlockSheet;
