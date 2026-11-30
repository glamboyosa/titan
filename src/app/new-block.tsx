import * as Clipboard from 'expo-clipboard';
import * as ExpoLinking from 'expo-linking';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useEffectEvent, useRef, useState, type ComponentProps } from 'react';
import { AppState, Linking, Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { chatGPTPrompt, chatGPTUrl, looksLikePlan, parsePastedBlock } from '@/ai/chatgpt';
import { generateBlock } from '@/ai/generate-block';
import { listenForImports, takeImport } from '@/ai/handoff';
import { hasOpenAIKey } from '@/ai/openai-key';
import { shortcutName, shortcutUrl, type ImportPayload } from '@/ai/shortcut';
import type { BlockDraft } from '@/ai/validate-block';
import { BlockPreview } from '@/components/plan/block-preview';
import { Button } from '@/components/ui/button';
import { PressScale } from '@/components/ui/press-scale';
import { Rule } from '@/components/ui/rule';
import { Stepper } from '@/components/ui/stepper';
import { Text } from '@/components/ui/text';
import { addBlock } from '@/data/db';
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

/** A multiline field whose border is its focus ring. */
const Area = (props: ComponentProps<typeof TextInput> & { accessibilityLabel: string }) => {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      multiline
      placeholderTextColor={colors.muted}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      textAlignVertical="top"
      style={{
        minHeight: 120,
        padding: space.md,
        borderWidth: border.heavy,
        // The border is the focus ring (muted to ink), so the browser's own outline is switched off.
        borderColor: focused ? colors.ink : colors.muted,
        outlineWidth: 0,
        color: colors.ink,
        fontFamily: fonts.body,
        // 16 keeps iOS Safari from zooming the page when the field takes focus.
        fontSize: 16,
        lineHeight: 22,
      }}
      {...props}
    />
  );
};

/** One-time steps for the iPhone Shortcut. OpenAI doesn't document its Shortcuts action, so these follow the app as it is. */
const shortcutSteps = [
  `In Shortcuts, tap + and name the shortcut "${shortcutName}".`,
  'Add the ChatGPT app\'s "Ask ChatGPT" action. Set its message to Shortcut Input and turn on Start new chat.',
  'Add "Stop and Output" and set it to the Ask ChatGPT reply.',
  'Come back here and tap Run iPhone Shortcut. Allow Shortcuts to open Titan the first time.',
];

const maxWeeks = 16;

type ClipboardOffer = { kind: 'plan'; text: string } | { kind: 'paste-button' } | { kind: 'no-plan' };

const NewBlockSheet = () => {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  // A block can't start in a week that has begun, or days already trained would change plan.
  const [nextMonday] = useState(() => addDays(startOfWeek(toLocalDate(new Date())), 7));
  const [request, setRequest] = useState('');
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  // null until "Paste plan from ChatGPT" opens the field.
  const [pasted, setPasted] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(nextMonday);
  const [weeks, setWeeks] = useState(8);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [offer, setOffer] = useState<ClipboardOffer | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  // Set once the prompt has gone to ChatGPT. A sheet that opens without one (the app restarted)
  // takes a returning plan's own dates.
  const handoff = useRef(false);
  // Set by Open in ChatGPT: only then is the clipboard read on return.
  const awaitingClipboard = useRef(false);

  const busy = status.kind === 'generating' || status.kind === 'saving';
  const asked = request.trim() !== '';
  // A regenerate that fails keeps the last good preview, so it can still be accepted.
  const block = status.kind === 'idle' ? undefined : status.block;

  useEffect(() => {
    // Without a readable key the sheet still offers the ChatGPT path.
    hasOpenAIKey()
      .then(setHasKey)
      .catch(() => setHasKey(false));
  }, []);

  // A failed hand-off keeps the last good preview, like a failed regenerate.
  const fail = (message: string) =>
    setStatus((previous) => ({ kind: 'error', message, block: previous.kind === 'idle' ? undefined : previous.block }));

  /**
   * Runs a reply from ChatGPT through the same checks as a paste. After a restart the hand-off is
   * gone, so the plan's own dates stand, as long as it doesn't start in a week that has begun.
   */
  const importPlan = (text: string) => {
    // A reply that lands while a block generates or saves would be overwritten or race the save.
    if (busy) return;
    try {
      // After a hand-off the reply must match the dates on screen, like any preview.
      const dates = handoff.current ? { startDate, weeks } : null;
      const imported = parsePastedBlock(text, dates);
      if (!dates) {
        if (imported.startDate < nextMonday) throw new Error('That plan starts in a week that has begun');
        if (imported.weeks > maxWeeks) throw new Error(`That plan runs longer than ${maxWeeks} weeks`);
        setStartDate(imported.startDate);
        setWeeks(imported.weeks);
      }
      awaitingClipboard.current = false;
      setOffer(null);
      setStatus({ kind: 'preview', block: imported });
    } catch (error) {
      fail(errorMessage(error));
    }
  };

  const receive = (payload: ImportPayload | null) => {
    if (payload?.kind === 'plan') importPlan(payload.text);
    if (payload?.kind === 'error') fail(`The Shortcut stopped: ${payload.message}`);
  };

  // A plan sent back through the import-plan deep link, now or before this sheet opened.
  const onImport = useEffectEvent(() => receive(takeImport()));
  useEffect(() => listenForImports(onImport), []);

  // Back from ChatGPT: look for a copied plan, once per hand-off. iOS asks before an app reads the
  // clipboard, so there the system Paste button reads it on tap; elsewhere a plan is offered only
  // if found. Android only lets the focused window read the clipboard, so it waits for focus.
  useEffect(() => {
    const check = async () => {
      if (!awaitingClipboard.current) return;
      try {
        if (Platform.OS === 'ios' && Clipboard.isPasteButtonAvailable) {
          if (!(await Clipboard.hasStringAsync())) return;
          awaitingClipboard.current = false;
          setOffer({ kind: 'paste-button' });
          return;
        }
        const text = await Clipboard.getStringAsync();
        if (!looksLikePlan(text)) return;
        awaitingClipboard.current = false;
        setOffer({ kind: 'plan', text });
      } catch {
        // A clipboard Titan can't read just means no offer; the paste field still works.
      }
    };
    const subscription =
      Platform.OS === 'android'
        ? AppState.addEventListener('focus', check)
        : AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => subscription.remove();
  }, []);

  const generate = async () => {
    if (busy || !asked) return;
    setStatus({ kind: 'generating', block });
    try {
      setStatus({ kind: 'preview', block: await generateBlock({ request, startDate, weeks }) });
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error), block });
    }
  };

  // The ChatGPT app may ignore the link's prompt, so it is on the clipboard too.
  const openChatGPT = async () => {
    const blockRequest = { request, startDate, weeks };
    try {
      await Clipboard.setStringAsync(chatGPTPrompt(blockRequest));
      handoff.current = true;
      awaitingClipboard.current = true;
      setOffer(null);
      await Linking.openURL(chatGPTUrl(blockRequest));
      setPasted((current) => current ?? '');
    } catch (error) {
      setStatus({ kind: 'error', message: `Couldn't open ChatGPT: ${errorMessage(error)}`, block });
    }
  };

  const runShortcut = async () => {
    const blockRequest = { request, startDate, weeks };
    try {
      handoff.current = true;
      // `titan://import-plan` in a build, `exp://…/--/import-plan` in Expo Go.
      await Linking.openURL(shortcutUrl(chatGPTPrompt(blockRequest), ExpoLinking.createURL('import-plan')));
    } catch (error) {
      setStatus({ kind: 'error', message: `Couldn't open Shortcuts: ${errorMessage(error)}`, block });
    }
  };

  const checkPasted = () => {
    try {
      setStatus({ kind: 'preview', block: parsePastedBlock(pasted ?? '', { startDate, weeks }) });
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error), block });
    }
  };

  const accept = async (draft: BlockDraft) => {
    setStatus({ kind: 'saving', block: draft });
    try {
      // Ids only need to be unique on this phone, and two accepts never share a millisecond.
      await addBlock(db, { id: `${draft.startDate}-${Date.now().toString(36)}`, ...draft });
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

  const generateLabel = status.kind === 'generating' ? 'Generating…' : block ? 'Regenerate' : 'Generate';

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
        <Area
          value={request}
          onChangeText={setRequest}
          editable={!busy}
          accessibilityLabel="What do you want to train?"
          placeholder="Bigger arms and shoulders, same four days, keep my runs"
        />
      </View>
      {/* A request in flight already has its dates, so they can't change under it. */}
      <View style={{ gap: space.lg, opacity: busy ? 0.4 : 1, pointerEvents: busy ? 'none' : 'auto' }}>
        <StartPicker
          value={startDate}
          earliest={nextMonday}
          onChange={(date) => changeDates(() => setStartDate(date))}
        />
        <Stepper
          label="Weeks"
          value={weeks}
          step={1}
          min={1}
          max={maxWeeks}
          onChange={(value) => changeDates(() => setWeeks(value))}
        />
      </View>

      {hasKey && (
        <Button label={generateLabel} variant={block ? 'secondary' : 'primary'} disabled={busy || !asked} onPress={generate} />
      )}
      <Button
        label="Open in ChatGPT"
        variant={hasKey === false && !block ? 'primary' : 'secondary'}
        forward
        disabled={busy || !asked}
        onPress={openChatGPT}
      />
      {offer && (
        <View style={{ gap: space.sm, borderWidth: border.heavy, borderColor: colors.ink, padding: space.md }}>
          <Text variant="bodyStrong">{offer.kind === 'plan' ? 'Use the plan you copied?' : 'Copied ChatGPT’s reply?'}</Text>
          {offer.kind === 'plan' && (
            <Button label="Use plan" forward disabled={busy} onPress={() => importPlan(offer.text)} />
          )}
          {offer.kind === 'no-plan' && <Text tone="muted">There’s no plan on the clipboard yet.</Text>}
          {/* Stays after a miss, so a reply copied later can still be pasted. */}
          {offer.kind !== 'plan' && (
            <Clipboard.ClipboardPasteButton
              acceptedContentTypes={['plain-text']}
              backgroundColor={colors.accent}
              foregroundColor={colors.onAccent}
              cornerStyle="fixed"
              displayMode="iconAndLabel"
              style={{ height: 56, width: '100%' }}
              onPress={(data) => {
                if (data.type === 'text' && looksLikePlan(data.text)) importPlan(data.text);
                else setOffer({ kind: 'no-plan' });
              }}
            />
          )}
          <Button label="Not now" variant="secondary" onPress={() => setOffer(null)} />
        </View>
      )}
      {Platform.OS === 'ios' && (
        <>
          <Button label="Run iPhone Shortcut" variant="secondary" forward disabled={busy || !asked} onPress={runShortcut} />
          <Button
            label={showSetup ? 'Hide Shortcut setup' : 'Shortcut setup'}
            variant="secondary"
            onPress={() => setShowSetup((shown) => !shown)}
          />
          {showSetup && (
            <View style={{ gap: space.sm }}>
              {shortcutSteps.map((step, index) => (
                <View key={step} style={{ flexDirection: 'row', gap: space.md }}>
                  <Text variant="label" tone="ink" numeric style={{ paddingTop: 3 }}>
                    {index + 1}
                  </Text>
                  <Text style={{ flex: 1 }}>{step}</Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
      {pasted === null ? (
        <Button label="Paste plan from ChatGPT" variant="secondary" disabled={busy} onPress={() => setPasted('')} />
      ) : (
        <View style={{ gap: space.md }}>
          <View style={{ gap: space.xs }}>
            <Text variant="label">Plan from ChatGPT</Text>
            <Area
              value={pasted}
              onChangeText={setPasted}
              editable={!busy}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Plan from ChatGPT"
              placeholder="Paste ChatGPT's JSON reply"
            />
          </View>
          <Button label="Check plan" variant="secondary" disabled={busy || pasted.trim() === ''} onPress={checkPasted} />
        </View>
      )}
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
