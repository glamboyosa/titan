import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Platform, View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/theme-provider';
import { border, space } from '@/theme/tokens';

/** Text-only tab bar: a heavy rule on top, and an ink bar over the active tab. */
export const TabBar = ({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) => {
  const { colors } = useTheme();

  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        borderTopWidth: border.heavy,
        borderTopColor: colors.ink,
        backgroundColor: colors.paper,
        paddingBottom: insets.bottom,
      }}>
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const title = descriptors[route.key].options.title ?? route.name;
        return (
          <PressScale
            key={route.key}
            // VoiceOver doesn't announce role "tab" reliably, so iOS gets "button", as in Expo Router's own tab bar.
            accessibilityRole={Platform.OS === 'ios' ? 'button' : 'tab'}
            accessibilityState={{ selected: focused }}
            onPress={() => {
              // Emitting tabPress keeps screen listeners such as scroll-to-top working.
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigateToTab(route.key);
            }}
            onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
            style={{ flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingTop: space.xs }}>
            <View
              style={{
                position: 'absolute',
                top: 0,
                left: space.lg,
                right: space.lg,
                height: border.heavy,
                backgroundColor: focused ? colors.ink : 'transparent',
              }}
            />
            <Text variant="label" tone={focused ? 'ink' : 'muted'}>
              {title}
            </Text>
          </PressScale>
        );
      })}
    </View>
  );
};
