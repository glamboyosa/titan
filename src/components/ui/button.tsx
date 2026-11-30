import { View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { border, space } from '@/theme/tokens';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  /** Adds a trailing arrow for buttons that move you forward (start, next). */
  forward?: boolean;
  disabled?: boolean;
};

export const Button = ({ label, onPress, variant = 'primary', forward, disabled }: Props) => {
  const { colors } = useTheme();
  const primary = variant === 'primary';
  const tone = primary ? 'onAccent' : 'ink';

  return (
    <PressScale
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 56,
        paddingHorizontal: space.lg,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.sm,
        backgroundColor: primary ? colors.accent : 'transparent',
        borderWidth: primary ? 0 : border.heavy,
        borderColor: colors.ink,
        opacity: disabled ? 0.4 : 1,
      }}>
      <Text variant="display" size="sm" tone={tone}>
        {label}
      </Text>
      {forward && (
        <View accessibilityElementsHidden importantForAccessibility="no">
          <Text variant="display" size="sm" tone={tone}>
            →
          </Text>
        </View>
      )}
    </PressScale>
  );
};
