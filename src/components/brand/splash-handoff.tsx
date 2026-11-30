import { useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { TitanMark } from '@/components/brand/titan-mark';
import { useTheme } from '@/theme/theme-provider';

/**
 * Matches the native splash: `imageWidth` in app.json is 200 and the splash image is the mark on a
 * 20-cell square, so each cell is 10 pt there and here.
 */
const splashCell = 10;

/**
 * Takes over from the native splash with the same mark in the same place, plays one rep, then fades
 * out. The app underneath is already live and the overlay never takes a touch, so nothing waits on it.
 */
export const SplashHandoff = () => {
  const { colors } = useTheme();
  const [done, setDone] = useState(false);
  const opacity = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  const fadeOut = () =>
    opacity.set(
      withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }, (finished) => {
        if (finished) scheduleOnRN(setDone, true);
      }),
    );

  if (done) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center' }, style]}>
      <TitanMark cell={splashCell} play onDone={fadeOut} />
    </Animated.View>
  );
};
