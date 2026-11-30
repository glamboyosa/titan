import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { border, fonts, minTouch, space } from '@/theme/tokens';

type Props = {
  label: string;
  value: number;
  step: number;
  min?: number;
  max?: number;
  unit?: string;
  /** Shows the value formatted, such as a time of day. A formatted value is stepped, never typed. */
  format?: (value: number) => string;
  /** Keeps typed and stepped fractions, such as 7.5 kg dumbbells. Otherwise values are whole numbers. */
  fractions?: boolean;
  onChange: (value: number) => void;
};

// Two decimals is finer than any plate, and stops repeated fractional steps drifting into 12.499999.
const round = (value: number) => Number(value.toFixed(2));

/**
 * Thumb-sized −/+ control for weights and reps. Tapping the number types a value directly,
 * for big jumps such as a first session's starting weight.
 */
export const Stepper = ({ label, value, step, min = 0, max = Infinity, unit, format, fractions = false, onChange }: Props) => {
  const { colors } = useTheme();
  const [typing, setTyping] = useState<string>();
  const clean = (next: number) => Math.min(max, Math.max(min, fractions ? round(next) : Math.round(next)));
  const change = (delta: number) => {
    setTyping(undefined);
    onChange(clean(value + delta));
  };
  // Typed values apply on every keystroke: iOS decimal pads have no return key, and a tap on
  // "Log set" must see the number on screen without waiting for the field to blur.
  const type = (text: string) => {
    setTyping(text);
    // Typed text is the one genuine string input here; commas cover locales that use them as decimals.
    const typed = Number(text.replace(',', '.'));
    if (text.trim() !== '' && Number.isFinite(typed)) onChange(clean(typed));
  };

  // Drawn as bars rather than glyphs: the display face has no true minus sign, so − and + never matched.
  const bar = { position: 'absolute' as const, backgroundColor: colors.ink };
  const control = (delta: number, hint: string) => {
    const atLimit = delta < 0 ? value <= min : value >= max;
    return (
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={`${hint} ${label}`}
        disabled={atLimit}
        onPress={() => change(delta)}
        style={{
          width: minTouch + 12,
          height: minTouch + 12,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: border.heavy,
          borderColor: colors.ink,
          opacity: atLimit ? 0.3 : 1,
        }}>
        <View style={[bar, { width: 18, height: 3 }]} />
        {delta > 0 && <View style={[bar, { width: 3, height: 18 }]} />}
      </PressScale>
    );
  };

  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label">{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {control(-step, 'Decrease')}
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ text: format ? format(value) : `${value}${unit ? ` ${unit}` : ''}` }}
          accessibilityHint={format ? undefined : 'Double tap to type a value'}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, ...(format ? [] : [{ name: 'activate' }])]}
          onAccessibilityAction={(event) => {
            const action = event.nativeEvent.actionName;
            if (action === 'activate') setTyping(String(value));
            else change(action === 'increment' ? step : -step);
          }}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: space.xs }}>
          {/* The display face has proportional digits; the value sits centred between fixed
              buttons, so a width change re-centres the number without moving the controls. */}
          {typing === undefined ? (
            <Text variant="display" size="lg" numeric={!!format} onPress={format ? undefined : () => setTyping(String(value))}>
              {format ? format(value) : value}
            </Text>
          ) : (
            <TextInput
              autoFocus
              value={typing}
              onChangeText={type}
              onBlur={() => setTyping(undefined)}
              onSubmitEditing={() => setTyping(undefined)}
              keyboardType="decimal-pad"
              returnKeyType="done"
              selectTextOnFocus
              accessibilityLabel={label}
              style={{
                minWidth: 72,
                textAlign: 'center',
                fontFamily: fonts.display,
                fontSize: 40,
                color: colors.ink,
                borderBottomWidth: border.heavy,
                borderColor: colors.ink,
                outlineWidth: 0,
                padding: 0,
              }}
            />
          )}
          {unit && <Text variant="label">{unit}</Text>}
        </View>
        {control(step, 'Increase')}
      </View>
    </View>
  );
};
