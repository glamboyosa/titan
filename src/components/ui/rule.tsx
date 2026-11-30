import { View, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/theme-provider';
import { border } from '@/theme/tokens';

type Props = { weight?: keyof typeof border; style?: ViewStyle };

/** Hairline rules separate rows; heavy ink rules separate sections. */
export const Rule = ({ weight = 'hairline', style }: Props) => {
  const { colors } = useTheme();
  return (
    <View
      style={[
        {
          height: border[weight],
          backgroundColor: weight === 'heavy' ? colors.ink : colors.rule,
        },
        style,
      ]}
    />
  );
};
