import type { ReactNode } from 'react';
import { Pressable, StyleSheet, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import {
  createAnimatedComponent,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

const AnimatedPressable = createAnimatedComponent(Pressable);

const pressTiming = { duration: 120, easing: Easing.out(Easing.cubic) };

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
};

/**
 * Pressable that shrinks slightly the moment a finger lands, so feedback comes on press
 * rather than on release. With reduced motion on, it dims instead of scaling. The setting is
 * read once at launch, so a change applies after the app restarts.
 */
export const PressScale = ({ style, children, onPressIn, onPressOut, ...rest }: Props) => {
  const reducedMotion = useReducedMotion();
  const pressed = useSharedValue(0);
  // The animated style is applied last, so the dim has to multiply the caller's opacity
  // (a disabled button's 0.4) rather than replace it.
  const baseOpacity = StyleSheet.flatten(style)?.opacity ?? 1;

  const animatedStyle = useAnimatedStyle(() =>
    reducedMotion
      ? { opacity: baseOpacity * (1 - pressed.get() * 0.25) }
      : { transform: [{ scale: 1 - pressed.get() * 0.03 }] },
  );

  return (
    <AnimatedPressable
      style={[style, animatedStyle]}
      onPressIn={(event) => {
        pressed.set(withTiming(1, pressTiming));
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        pressed.set(withTiming(0, pressTiming));
        onPressOut?.(event);
      }}
      {...rest}>
      {children}
    </AnimatedPressable>
  );
};
