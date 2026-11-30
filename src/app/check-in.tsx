import { scanFromURLAsync } from 'expo-camera';
import * as Brightness from 'expo-brightness';
import * as ImagePicker from 'expo-image-picker';
import { useKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { QrCode } from '@/components/check-in/qr-code';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import {
  loadCheckInCode,
  readCheckInPayload,
  saveCheckInCode,
  type CheckInCode,
} from '@/integrations/gymmaster/check-in';
import { parseKioskCode, tryKioskCheckIn } from '@/integrations/gymmaster';
import { ThemeProvider } from '@/theme/theme-provider';
import { minTouch, space } from '@/theme/tokens';

/**
 * Full brightness while the code is on screen, so the door scanner can read it in daylight. iOS keeps
 * app brightness after the user switches apps, so it is handed back whenever Titan leaves the foreground.
 */
const useFullBrightness = (showing: boolean) => {
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => subscription.remove();
  }, []);

  const on = showing && foreground;
  useEffect(() => {
    if (!on || Platform.OS === 'web') return;
    let left = false;
    let previous: number | undefined;
    Brightness.getBrightnessAsync().then((value) => {
      if (left) return;
      previous = value;
      return Brightness.setBrightnessAsync(1);
    });
    return () => {
      left = true;
      // Android can hand the screen back to the system setting; iOS needs the old value set again.
      if (Platform.OS === 'android') Brightness.restoreSystemBrightnessAsync();
      else if (previous !== undefined) Brightness.setBrightnessAsync(previous);
    };
  }, [on]);
};

const pickImage = async (source: 'camera' | 'library') => {
  if (source === 'library') return ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images' });
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error('Titan needs the camera to photograph the code.');
  return ImagePicker.launchCameraAsync({ mediaTypes: 'images' });
};

const CheckIn = () => {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  // The space left between the title and the button, so large text on a short phone never pushes the code under it.
  const [room, setRoom] = useState<{ width: number; height: number }>();
  const [code, setCode] = useState<CheckInCode | null>();
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState<string>();
  const [kiosk, setKiosk] = useState<string>();

  useEffect(() => {
    // A stored code that no longer parses is shown as missing, so a fresh scan replaces it.
    loadCheckInCode()
      .then(setCode)
      .catch(() => {
        setError('The saved code couldn’t be read. Scan it again.');
        setCode(null);
      });
  }, []);

  const showing = code && !replacing;
  useFullBrightness(Boolean(showing));

  const scan = async (source: 'camera' | 'library') => {
    setError(undefined);
    try {
      const picked = await pickImage(source);
      if (picked.canceled) return;
      const payload = readCheckInPayload(await scanFromURLAsync(picked.assets[0].uri, ['qr']));
      if (!payload) {
        setError('No QR code found. Crop the image to the code and try again.');
        return;
      }
      setCode(await saveCheckInCode(payload));
      setReplacing(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };

  // The door screen's QR changes about every minute, so this photographs it and sends it straight away.
  const checkInAtDoor = async () => {
    setKiosk('Checking in…');
    try {
      const picked = await pickImage('camera');
      if (picked.canceled) return setKiosk(undefined);
      const payload = readCheckInPayload(await scanFromURLAsync(picked.assets[0].uri, ['qr']));
      const door = payload ? parseKioskCode(payload) : null;
      if (!door) return setKiosk('That isn’t the door screen’s check-in code. Try again closer.');
      const reply = await tryKioskCheckIn(door);
      setKiosk(`GymMaster replied ${reply.status}: ${reply.body || '(empty)'}`);
    } catch (caught) {
      setKiosk(caught instanceof Error ? caught.message : String(caught));
    }
  };

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: '#ffffff',
        paddingTop: insets.top + space.sm,
        paddingBottom: insets.bottom + space.lg,
        paddingHorizontal: space.lg,
        gap: space.lg,
      }}>
      {/* oxlint-disable-next-line react/style-prop-object -- expo-status-bar's style is a string. */}
      <StatusBar style="dark" />
      <Pressable
        accessibilityRole="button"
        onPress={() => router.back()}
        hitSlop={space.sm}
        style={{ minHeight: minTouch, justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Text variant="label" tone="ink">
          Close
        </Text>
      </Pressable>
      <Text variant="display" size="xl" accessibilityRole="header">
        Check in
      </Text>
      {Platform.OS !== 'web' && (
        <View style={{ gap: space.sm }}>
          <Button label="Scan the door screen" forward onPress={checkInAtDoor} />
          {kiosk && (
            <Text selectable accessibilityLiveRegion="polite">
              {kiosk}
            </Text>
          )}
        </View>
      )}

      {code === undefined ? null : showing ? (
        <>
          {/* Keyed so React mounts a fresh View instead of reusing the scan view's, which would never report a layout. */}
          <View
            key="code"
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
            onLayout={(event) => setRoom(event.nativeEvent.layout)}>
            {room && <QrCode payload={code.payload} size={Math.min(room.width, room.height)} />}
          </View>
          <Button label="Replace code" variant="secondary" onPress={() => setReplacing(true)} />
        </>
      ) : (
        <>
          <View style={{ flex: 1, gap: space.sm }}>
            <Text variant="bodyStrong">Scan your gym QR once</Text>
            <Text tone="muted">
              Take a photo of the QR in the gym’s app, or pick a screenshot of it. Titan keeps it on this phone.
            </Text>
            {error && <Text accessibilityLiveRegion="polite">{error}</Text>}
          </View>
          <View style={{ gap: space.sm }}>
            <Button label="Choose screenshot" onPress={() => scan('library')} />
            {Platform.OS !== 'web' && <Button label="Take photo" variant="secondary" onPress={() => scan('camera')} />}
            {code && (
              <Button
                label="Cancel"
                variant="secondary"
                onPress={() => {
                  setError(undefined);
                  setReplacing(false);
                }}
              />
            )}
          </View>
        </>
      )}
    </View>
  );
};

/** The code sits on white in both themes, so the whole screen uses the light palette. */
const CheckInScreen = () => (
  <ThemeProvider scheme="light">
    <CheckIn />
  </ThemeProvider>
);

export default CheckInScreen;
