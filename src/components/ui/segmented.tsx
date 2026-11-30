import { View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { border, minTouch } from '@/theme/tokens';

type Props<T extends string> = {
  /** Read by screen readers as the group's name. */
  label: string;
  options: { value: T; label: string }[];
  value?: T | null;
  onChange: (value: T) => void;
};

/** A row of hard-bordered choices sharing their edges; the chosen one fills with the accent. */
export const Segmented = <T extends string>({ label, options, value, onChange }: Props<T>) => {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row' }}>
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <PressScale
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => onChange(option.value)}
            style={{
              flex: 1,
              minHeight: minTouch + 4,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: border.heavy,
              borderColor: colors.ink,
              // Neighbours overlap by one border so every edge stays the same weight.
              marginLeft: index === 0 ? 0 : -border.heavy,
              backgroundColor: selected ? colors.accent : 'transparent',
            }}>
            <Text variant="label" tone={selected ? 'onAccent' : 'ink'}>
              {option.label}
            </Text>
          </PressScale>
        );
      })}
    </View>
  );
};
