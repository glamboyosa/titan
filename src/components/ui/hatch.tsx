import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/theme-provider';

const spacing = 6;
// Enough lines to cover a cell up to about 120pt wide, such as week-strip days on a tablet or web.
const lines = 40;

/**
 * Diagonal hatching for away days and deload weeks. React Native has no repeating gradient,
 * so it draws rotated hairlines across a square and clips them to the parent.
 */
export const Hatch = () => {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {Array.from({ length: lines }, (_, index) => (
        <View
          key={index}
          style={{
            position: 'absolute',
            top: -40,
            left: index * spacing - 40,
            width: 1,
            height: 160,
            backgroundColor: colors.rule,
            transform: [{ rotate: '45deg' }],
          }}
        />
      ))}
    </View>
  );
};
