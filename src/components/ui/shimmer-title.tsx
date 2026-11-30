import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { Text } from '@/components/ui/text';

type LetterProps = {
  letter: string;
  index: number;
  count: number;
  pull: SharedValue<number>;
  sweep: SharedValue<number>;
  syncing: boolean;
  reducedMotion: boolean;
};

const Letter = ({ letter, index, count, pull, sweep, syncing, reducedMotion }: LetterProps) => {
  const style = useAnimatedStyle(() => {
    if (syncing) {
      if (reducedMotion) return { opacity: 0.5 };
      // A highlight travels across the letters, like the shimmer on the site's name.
      const distance = Math.abs(sweep.get() * (count + 2) - 1 - index);
      return { opacity: 0.3 + 0.7 * Math.max(0, 1 - distance / 1.5) };
    }
    const progress = pull.get();
    if (progress <= 0.02) return { opacity: 1 };
    // Pulling fills the word in from the left; every letter lit means "release to sync".
    return { opacity: 0.2 + 0.8 * Math.min(1, Math.max(0, progress * count - index)) };
  });

  return (
    <Animated.View style={style}>
      <Text variant="display" size="xl">
        {letter === ' ' ? ' ' : letter}
      </Text>
    </Animated.View>
  );
};

type Props = {
  title: string;
  /** 0 at rest, 1 at the release point. Only iOS reports a pull; Android goes straight to syncing. */
  pull: SharedValue<number>;
  syncing: boolean;
};

/** The screen title as separate letters, so a pull and a sync can animate each one. */
export const ShimmerTitle = ({ title, pull, syncing }: Props) => {
  const reducedMotion = useReducedMotion();
  const sweep = useSharedValue(0);

  useEffect(() => {
    if (!syncing || reducedMotion) return;
    sweep.set(0);
    sweep.set(withRepeat(withTiming(1, { duration: 1100, easing: Easing.linear }), -1));
    return () => cancelAnimation(sweep);
  }, [syncing, reducedMotion, sweep]);

  const letters = [...title.toUpperCase()];
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={title} style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {letters.map((letter, index) => (
        <Letter
          key={index}
          letter={letter}
          index={index}
          count={letters.length}
          pull={pull}
          sweep={sweep}
          syncing={syncing}
          reducedMotion={reducedMotion}
        />
      ))}
    </View>
  );
};
