import type { ReactElement, ReactNode } from 'react';
import { ScrollView, View, type RefreshControlProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { space } from '@/theme/tokens';

type Props = {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  refreshControl?: ReactElement<RefreshControlProps>;
  children?: ReactNode;
};

/** Page frame shared by every tab: mono eyebrow, display title, heavy rule, then content. */
export const Screen = ({ eyebrow, title, subtitle, refreshControl, children }: Props) => {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        // Lets a tap on a button land while the keyboard is up, and scrolls focused fields above it on iOS.
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={refreshControl}
        contentContainerStyle={{
          paddingTop: insets.top + space.lg,
          paddingHorizontal: space.lg,
          paddingBottom: space.xxl,
          gap: space.lg,
        }}>
        {/* The eyebrow keeps its line while data loads, so the title never jumps down. */}
        <Text variant="label" style={{ minHeight: 16 }}>
          {eyebrow}
        </Text>
        <View style={{ marginTop: -space.sm, gap: space.xs }}>
          <Text variant="display" size="xl" accessibilityRole="header">
            {title}
          </Text>
          {/* An empty string reserves the subtitle's line while data loads. */}
          {subtitle !== undefined && (
            <Text tone="muted" style={{ minHeight: 22 }}>
              {subtitle}
            </Text>
          )}
        </View>
        <Rule weight="heavy" />
        {children}
      </ScrollView>
      {/* Paper behind the status bar, so scrolled content never runs under the clock. */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: colors.paper }} />
    </View>
  );
};
