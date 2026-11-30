import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { space } from '@/theme/tokens';

type Props = { eyebrow?: string; title: string; children?: ReactNode };

/** Page frame shared by every tab: mono eyebrow, display title, heavy rule, then content. */
export const Screen = ({ eyebrow, title, children }: Props) => {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      // Lets a tap on a button land while the keyboard is up, and scrolls focused fields above it on iOS.
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{
        paddingTop: insets.top + space.lg,
        paddingHorizontal: space.lg,
        paddingBottom: space.xxl,
        gap: space.lg,
      }}>
      {eyebrow && <Text variant="label">{eyebrow}</Text>}
      <Text variant="display" size="xl" accessibilityRole="header" style={{ marginTop: -space.sm }}>
        {title}
      </Text>
      <Rule weight="heavy" />
      {children}
    </ScrollView>
  );
};
