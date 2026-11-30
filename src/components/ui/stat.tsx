import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { border, space } from '@/theme/tokens';

/**
 * A ruled grid of numbers. The grid draws the top and left edges and each cell its right and
 * bottom, so every line is the same weight however the cells wrap.
 */
export const StatGrid = ({ children }: { children: ReactNode }) => {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        borderTopWidth: border.heavy,
        borderLeftWidth: border.heavy,
        borderColor: colors.ink,
      }}>
      {children}
    </View>
  );
};

type Props = { label: string; value: string; unit?: string; wide?: boolean };

export const Stat = ({ label, value, unit, wide }: Props) => {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}${unit ? ` ${unit}` : ''}`}
      style={{
        width: wide ? '100%' : '50%',
        padding: space.md,
        gap: space.xs,
        borderRightWidth: border.heavy,
        borderBottomWidth: border.heavy,
        borderColor: colors.ink,
      }}>
      <Text variant="label">{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.xs }}>
        <Text variant="display" size={wide ? 'xl' : 'lg'} numeric adjustsFontSizeToFit numberOfLines={1} style={{ flexShrink: 1 }}>
          {value}
        </Text>
        {unit && (
          <Text variant="label" tone="ink">
            {unit}
          </Text>
        )}
      </View>
    </View>
  );
};
