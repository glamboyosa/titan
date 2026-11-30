import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, Platform, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { cancelRestEnd, scheduleRestEnd } from '@/notifications/device';
import { useNotificationSettings } from '@/notifications/settings';
import { useTheme } from '@/theme/theme-provider';
import { minTouch, space } from '@/theme/tokens';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

type Props = { totalSec: number; onDone: () => void };

/**
 * Counts down the rest after a logged set, from the moment it mounts (the caller keys it per set).
 * The end is wall-clock time, so the count stays right after the app was in the background, and
 * with the rest timer notification on, the phone alerts at that time while Titan is in the background.
 */
export const RestTimer = ({ totalSec, onDone }: Props) => {
  const { colors } = useTheme();
  const [endsAt] = useState(() => Date.now() + totalSec * 1000);
  const [now, setNow] = useState(() => Date.now());
  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const progress = useSharedValue(remaining / totalSec);
  const notify = useNotificationSettings()?.restTimer ?? false;

  useEffect(() => {
    // The bar is a timer, not decoration, so it keeps moving with reduced motion on.
    progress.set(withTiming(0, { duration: Math.max(0, endsAt - Date.now()), easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [endsAt, progress]);

  // Only while backgrounded: in the foreground the timer itself announces the end. Returning,
  // skipping or undoing the set unmounts the timer, which takes the alert back.
  useEffect(() => {
    if (!notify) return;
    // Chained so a quick return cannot cancel before the schedule lands, and a failed step never blocks the next.
    let pending = Promise.resolve();
    const queue = (task: () => Promise<void>) => {
      pending = pending.catch(() => undefined).then(task);
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' && Date.now() < endsAt) queue(() => scheduleRestEnd(endsAt));
      if (state === 'active') queue(cancelRestEnd);
    });
    return () => {
      subscription.remove();
      queue(cancelRestEnd);
    };
  }, [endsAt, notify]);

  useEffect(() => {
    if (remaining > 0) return;
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    AccessibilityInfo.announceForAccessibility('Rest over');
    onDone();
  }, [remaining, onDone]);

  const barStyle = useAnimatedStyle(() => ({ width: `${progress.get() * 100}%` }));

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
          <Text variant="label" tone="ink">Rest</Text>
          <Text variant="display" size="md" numeric accessibilityLabel={`${remaining} seconds of rest left`}>
            {clock(remaining)}
          </Text>
        </View>
        <PressScale
          accessibilityRole="button"
          onPress={onDone}
          style={{ minHeight: minTouch, minWidth: minTouch, alignItems: 'flex-end', justifyContent: 'center' }}>
          <Text variant="label" tone="ink">Skip</Text>
        </PressScale>
      </View>
      <View style={{ height: 6, backgroundColor: colors.surface }}>
        <Animated.View style={[{ height: 6, backgroundColor: colors.accent }, barStyle]} />
      </View>
    </View>
  );
};
