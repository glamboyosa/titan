import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, RefreshControl, View } from 'react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Rule } from '@/components/ui/rule';
import { ShimmerTitle } from '@/components/ui/shimmer-title';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { space } from '@/theme/tokens';

/**
 * The pull distance over which the title's letters fill in. iOS fires its refresh control at its own
 * threshold, mid-pull, so the letters show progress rather than promising an exact release point.
 */
const fillDistance = 80;

type Props = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  /**
   * Turns on pull-to-sync: the title's letters track the pull and shimmer while this runs.
   * Resolves `false` when part of the sync failed, which plays a warning haptic instead of success.
   */
  onRefresh?: () => Promise<boolean>;
  children?: ReactNode;
};

/** Page frame shared by every tab: mono eyebrow, display title, heavy rule, then content. */
export const Screen = ({ eyebrow, title, subtitle, onRefresh, children }: Props) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [pulling, setPulling] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const progress = useSharedValue(0);
  const dragging = useSharedValue(false);
  const shownPulling = useSharedValue(false);

  // iOS reports a pull as negative scroll offset while the finger is down. A fling that rubber-bands
  // past the top isn't a pull, so only drags count. Android doesn't overscroll and goes straight to syncing.
  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      dragging.set(true);
    },
    onEndDrag: () => {
      dragging.set(false);
    },
    onScroll: (event) => {
      const next = dragging.get() ? Math.max(0, -event.contentOffset.y) / fillDistance : 0;
      progress.set(next);
      const isPulling = next > 0.1;
      if (isPulling === shownPulling.get()) return;
      shownPulling.set(isPulling);
      scheduleOnRN(setPulling, isPulling);
    },
  });

  const refresh = async () => {
    if (!onRefresh) return;
    // iOS plays its own haptic when the refresh control fires; Android doesn't, so it gets one here.
    if (Platform.OS === 'android') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSyncing(true);
    try {
      // A sync that throws counts as a failed sync: warning haptic, not silence.
      const ok = await onRefresh().catch(() => false);
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
      }
      AccessibilityInfo.announceForAccessibility(ok ? 'Synced' : 'Sync finished with errors');
    } finally {
      setSyncing(false);
    }
  };

  const label = syncing ? 'Syncing…' : onRefresh && pulling ? 'Pull to sync' : eyebrow;

  return (
    <View style={{ flex: 1 }}>
      <Animated.ScrollView
        // Lets a tap on a button land while the keyboard is up, and scrolls focused fields above it on iOS.
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        onScroll={onRefresh ? onScroll : undefined}
        scrollEventThrottle={16}
        refreshControl={
          onRefresh ? (
            // The title's letters are the indicator on iOS, so the spinner there is invisible.
            <RefreshControl refreshing={syncing} onRefresh={refresh} tintColor="transparent" colors={[colors.accent]} />
          ) : undefined
        }
        contentContainerStyle={{
          paddingTop: insets.top + space.lg,
          paddingHorizontal: space.lg,
          paddingBottom: space.xxl,
          gap: space.lg,
        }}>
        {/* The eyebrow keeps its line while data loads, so the title never jumps down. */}
        <Text variant="label" tone={syncing || pulling ? 'ink' : 'muted'} style={{ minHeight: 16 }}>
          {label}
        </Text>
        <View style={{ marginTop: -space.sm, gap: space.xs }}>
          {onRefresh ? (
            <ShimmerTitle title={title} pull={progress} syncing={syncing} />
          ) : (
            <Text variant="display" size="xl" accessibilityRole="header">
              {title}
            </Text>
          )}
          {/* An empty string reserves the subtitle's line while data loads. */}
          {subtitle !== undefined && (
            <Text tone="muted" style={{ minHeight: 22 }}>
              {subtitle}
            </Text>
          )}
        </View>
        <Rule weight="heavy" />
        {children}
      </Animated.ScrollView>
      {/* Paper behind the status bar, so scrolled content never runs under the clock. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: colors.paper }} />
    </View>
  );
};
