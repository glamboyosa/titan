import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { frameAt, spriteDuration, type Frame, type Rect, type Tone } from '@/components/brand/frames';
import { useTheme } from '@/theme/theme-provider';

const Rects = ({ rects, cell, tones }: { rects: Rect[]; cell: number; tones: Record<Tone, string> }) =>
  rects.map((rect, index) => (
    <View
      key={index}
      style={{
        position: 'absolute',
        left: rect.x * cell,
        top: rect.y * cell,
        width: rect.w * cell,
        height: rect.h * cell,
        backgroundColor: tones[rect.tone],
      }}
    />
  ));

type LayerProps = { frames: Frame[]; index: number; clock: SharedValue<number>; cell: number; tones: Record<Tone, string> };

const Layer = ({ frames, index, clock, cell, tones }: LayerProps) => {
  const style = useAnimatedStyle(() => ({ opacity: frameAt(frames, clock.get()) === index ? 1 : 0 }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Rects rects={frames[index].rects} cell={cell} tones={tones} />
    </Animated.View>
  );
};

type Props = {
  frames: Frame[];
  /** Grid size in cells. */
  width: number;
  height: number;
  /** Points per grid cell. */
  cell: number;
  /**
   * Plays the frames once on mount when true; otherwise shows the last frame, still. Reduced motion
   * also shows the last frame, and calls `onDone` straight away.
   */
  play: boolean;
  delay?: number;
  /** Shows nothing until playback starts, instead of holding the first frame through `delay`. */
  hiddenUntilStart?: boolean;
  onDone?: () => void;
};

/**
 * A pixel sprite that steps through whole frames, with no tweening between them, like a CSS
 * `steps()` animation. Every frame is mounted up front and the UI thread flips their opacity,
 * so playback never waits on React. It never takes touches.
 */
export const Sprite = ({ frames, width, height, cell, play, delay = 0, hiddenUntilStart = false, onDone }: Props) => {
  const { colors } = useTheme();
  const tones = { bar: colors.ink, plate: colors.accent };
  const reducedMotion = useReducedMotion();
  const animate = play && !reducedMotion;
  const total = spriteDuration(frames);
  // Below zero shows no frame; the mark instead holds its first frame so the splash handoff never blinks.
  const clock = useSharedValue(animate ? (hiddenUntilStart ? -1 : 0) : total);

  // Plays once per mount: a re-render must not restart a sprite that has already run.
  useEffect(() => {
    if (!play) return;
    if (reducedMotion) {
      onDone?.();
      return;
    }
    clock.set(
      withDelay(
        delay,
        withTiming(total, { duration: total, easing: Easing.linear }, (finished) => {
          if (finished && onDone) scheduleOnRN(onDone);
        }),
      ),
    );
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: width * cell, height: height * cell }}>
      {animate ? (
        frames.map((_frame, index) => <Layer key={index} frames={frames} index={index} clock={clock} cell={cell} tones={tones} />)
      ) : (
        <Rects rects={frames[frames.length - 1].rects} cell={cell} tones={tones} />
      )}
    </View>
  );
};
