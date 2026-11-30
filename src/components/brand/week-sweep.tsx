import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { burstSize } from '@/components/brand/frames';
import { Burst } from '@/components/brand/titan-mark';
import { useTheme } from '@/theme/theme-provider';

const stepMs = 50;
const holdMs = 250;
const days = 7;
const burstCell = 3;

const Segment = ({ index, clock }: { index: number; clock: SharedValue<number> }) => {
  const { colors } = useTheme();
  const style = useAnimatedStyle(() => {
    const elapsed = clock.get();
    return { opacity: elapsed >= index * stepMs && elapsed < days * stepMs + holdMs ? 1 : 0 };
  });
  return <Animated.View style={[{ flex: 1, backgroundColor: colors.accent }, style]} />;
};

/**
 * A week-on-plan flourish for the week strip: the days light up one by one along the top edge,
 * left to right in whole steps, then a burst pops at the end. `top` places it over the strip's top border.
 */
export const WeekSweep = ({ top, height }: { top: number; height: number }) => {
  const reducedMotion = useReducedMotion();
  const clock = useSharedValue(0);

  useEffect(() => {
    const total = days * stepMs + holdMs;
    clock.set(withTiming(total, { duration: total, easing: Easing.linear }));
  }, [clock]);

  if (reducedMotion) return null;

  const offset = (burstSize * burstCell) / 2;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top, left: 0, right: 0, height }}>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {Array.from({ length: days }, (_, index) => (
          <Segment key={index} index={index} clock={clock} />
        ))}
      </View>
      <View style={{ position: 'absolute', right: -offset, top: height / 2 - offset }}>
        <Burst cell={burstCell} delay={(days - 1) * stepMs} />
      </View>
    </View>
  );
};
