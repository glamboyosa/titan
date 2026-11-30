import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Platform, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { PressScale } from '@/components/ui/press-scale';
import { Stepper } from '@/components/ui/stepper';
import { Text } from '@/components/ui/text';
import { notificationPermission, requestNotificationPermission, type Permission } from '@/notifications/device';
import { formatClock, type NotificationSettings } from '@/notifications/plan';
import { saveNotificationSettings, useNotificationSettings } from '@/notifications/settings';
import { useTheme } from '@/theme/theme-provider';
import { border, minTouch, space } from '@/theme/tokens';

type Toggle = 'morning' | 'runNudge' | 'restTimer';

const toggles: { key: Toggle; label: string }[] = [
  { key: 'morning', label: 'Morning reminder' },
  { key: 'runNudge', label: 'Run nudge' },
  { key: 'restTimer', label: 'Rest timer' },
];

const lastMinute = 23 * 60 + 45;

/** A square-edged on/off switch, labelled on the left so the whole row is the touch target. */
const Switch = ({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) => {
  const { colors } = useTheme();
  return (
    <PressScale
      accessibilityRole="switch"
      accessibilityLabel={label}
      aria-checked={on}
      onPress={onPress}
      style={{ minHeight: minTouch + 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
      <Text variant="bodyStrong">{label}</Text>
      <View
        style={{
          width: 52,
          height: 28,
          padding: 3,
          borderWidth: border.heavy,
          borderColor: colors.ink,
          backgroundColor: on ? colors.accent : 'transparent',
          alignItems: on ? 'flex-end' : 'flex-start',
        }}>
        <View style={{ width: 18, height: 18, backgroundColor: on ? colors.onAccent : colors.ink }} />
      </View>
    </PressScale>
  );
};

/**
 * The three notification switches and the reminder time. The first switch turned on asks for
 * permission; once the system has refused it, only the phone's settings can turn it back on.
 */
export const NotificationSettingsSection = () => {
  const settings = useNotificationSettings();
  const [permission, setPermission] = useState<Permission>();
  const [error, setError] = useState<string | null>(null);

  const readPermission = useCallback(() => {
    notificationPermission().then(setPermission);
  }, []);

  // Coming back from the phone's settings is the usual way a refusal turns into a grant.
  useFocusEffect(readPermission);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') readPermission();
    });
    return () => subscription.remove();
  }, [readPermission]);

  if (!settings || !permission) return null;

  const save = (next: NotificationSettings) => {
    setError(null);
    saveNotificationSettings(next).catch(() => setError('Titan could not save that setting.'));
  };

  const blocked = permission === 'denied';
  // Without a grant nothing is scheduled, so every switch shows off whatever is stored, and a tap asks.
  const isOn = (key: Toggle) => settings[key] && permission === 'granted';

  const turnOn = async (key: Toggle) => {
    const granted = permission === 'granted' ? permission : await requestNotificationPermission();
    setPermission(granted);
    if (granted === 'granted') save({ ...settings, [key]: true });
  };

  const toggle = (key: Toggle) => {
    if (isOn(key)) return save({ ...settings, [key]: false });
    setError(null);
    turnOn(key).catch(() => setError('Titan could not ask for notification permission.'));
  };

  return (
    <View style={{ gap: space.sm }}>
      {blocked && (
        <View style={{ gap: space.md, paddingBottom: space.sm }}>
          <Text accessibilityLiveRegion="polite">
            Notifications are off for Titan in your phone’s settings. Turn them on there to get reminders.
          </Text>
          {Platform.OS !== 'web' && <Button label="Open settings" variant="secondary" onPress={() => Linking.openSettings()} />}
        </View>
      )}
      {toggles.map(({ key, label }) => (
        <View key={key} style={{ gap: space.sm }}>
          <Switch label={label} on={isOn(key)} onPress={() => toggle(key)} />
          {key === 'morning' && isOn('morning') && (
            <Stepper
              label="Reminder time"
              value={settings.morningAt}
              step={15}
              max={lastMinute}
              format={formatClock}
              onChange={(morningAt) => save({ ...settings, morningAt })}
            />
          )}
        </View>
      ))}
      {error && <Text accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  );
};
