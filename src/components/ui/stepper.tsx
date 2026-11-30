import { View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { border, minTouch, space } from '@/theme/tokens';

type Props = {
  label: string;
  value: number;
  step: number;
  min?: number;
  unit?: string;
  onChange: (value: number) => void;
};

/** Thumb-sized −/+ control for weights and reps, so logging a set never needs the keyboard. */
export const Stepper = ({ label, value, step, min = 0, unit, onChange }: Props) => {
  const { colors } = useTheme();
  // Round to the step's precision so repeated 2.5 kg steps never drift into 12.499999.
  const decimals = (String(step).split('.')[1] ?? '').length;
  const change = (delta: number) =>
    onChange(Math.max(min, Number((value + delta).toFixed(decimals))));

  // Drawn as bars rather than glyphs: the display face has no true minus sign, so − and + never matched.
  const bar = { position: 'absolute' as const, backgroundColor: colors.ink };
  const control = (delta: number, hint: string) => (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${hint} ${label}`}
      disabled={delta < 0 && value <= min}
      onPress={() => change(delta)}
      style={{
        width: minTouch + 12,
        height: minTouch + 12,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: border.heavy,
        borderColor: colors.ink,
        opacity: delta < 0 && value <= min ? 0.3 : 1,
      }}>
      <View style={[bar, { width: 18, height: 3 }]} />
      {delta > 0 && <View style={[bar, { width: 3, height: 18 }]} />}
    </PressScale>
  );

  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label">{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {control(-step, 'Decrease')}
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ text: `${value.toFixed(decimals)}${unit ? ` ${unit}` : ''}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(event) =>
            change(event.nativeEvent.actionName === 'increment' ? step : -step)
          }
          style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: space.xs }}>
          {/* The display face has proportional digits; the value sits centred between fixed
              buttons, so a width change re-centres the number without moving the controls. */}
          <Text variant="display" size="lg">
            {value.toFixed(decimals)}
          </Text>
          {unit && <Text variant="label">{unit}</Text>}
        </View>
        {control(step, 'Increase')}
      </View>
    </View>
  );
};
