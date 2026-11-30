import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { Platform, RefreshControl, View } from 'react-native';
import Animated, { runOnJS, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rule } from '@/components/ui/rule';
import { ShimmerTitle } from '@/components/ui/shimmer-title';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { space } from '@/theme/tokens';

/** How far a pull travels before releasing syncs, matching where iOS's own refresh control fires. */
const releaseDistance = 80;

type Pull = 'idle' | 'pulling' | 'release';

const pullLabels: Record<Exclude<Pull, 'idle'>, string> = { pulling: 'Pull to sync', release: 'Release to sync' };

const tap = () => {
  if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
};

type Props = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  /** Turns on pull-to-sync: the title's letters track the pull and shimmer while this runs. */
  onRefresh?: () => Promise<void>;
  children?: ReactNode;
};

/** Page frame shared by every tab: mono eyebrow, display title, heavy rule, then content. */
export const Screen = ({ eyebrow, title, subtitle, onRefresh, children }: Props) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const [pull, setPull] = useState<Pull>('idle');
  const [syncing, setSyncing] = useState(false);
  const progress = useSharedValue(0);
  const phase = useSharedValue<Pull>('idle');

  // iOS reports a pull as negative scroll offset; Android doesn't overscroll, so it skips straight to syncing.
  const onScroll = useAnimatedScrollHandler((event) => {
    const next = Math.max(0, -event.contentOffset.y) / releaseDistance;
    progress.set(next);
    const nextPhase: Pull = next >= 1 ? 'release' : next > 0.1 ? 'pulling' : 'idle';
    if (nextPhase === phase.get()) return;
    phase.set(nextPhase);
    runOnJS(setPull)(nextPhase);
    if (nextPhase === 'release') runOnJS(tap)();
  });

  const refresh = async () => {
    if (!onRefresh) return;
    if (Platform.OS === 'android') tap();
    setSyncing(true);
    try {
      await onRefresh();
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      setSyncing(false);
    }
  };

  const label = syncing ? 'Syncing…' : onRefresh && pull !== 'idle' ? pullLabels[pull] : eyebrow;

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
        <Text variant="label" tone={syncing || pull !== 'idle' ? 'ink' : 'muted'} style={{ minHeight: 16 }}>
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
