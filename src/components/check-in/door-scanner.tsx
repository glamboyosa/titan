import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { upsertEvidence } from '@/data/db';
import { useSync } from '@/hooks/use-sync';
import { kioskAccepted, parseKioskCode, tryKioskCheckIn } from '@/integrations/gymmaster';
import { toLocalDateString } from '@/integrations/types';
import { space } from '@/theme/tokens';

type Outcome = { kind: 'working' } | { kind: 'in' } | { kind: 'handed-off'; reason: string } | { kind: 'error'; message: string };

/**
 * Scans the QR on the gym's door screen. Titan checks in with the member's own saved GymMaster login;
 * if GymMaster won't take that, the same code goes to the official app, which knows what to do with it.
 */
export const DoorScanner = ({ onClose }: { onClose: () => void }) => {
  const db = useSQLiteContext();
  const { sync } = useSync();
  const [permission, requestPermission] = useCameraPermissions();
  const [outcome, setOutcome] = useState<Outcome>();
  // The camera reports the same code many times a second; only the first one is acted on.
  const handled = useRef(false);

  const onScan = async (data: string) => {
    if (handled.current) return;
    const door = parseKioskCode(data);
    if (!door) return;
    handled.current = true;
    setOutcome({ kind: 'working' });
    try {
      const reply = await tryKioskCheckIn(door);
      if (kioskAccepted(reply.status, reply.body)) {
        // Count today straight away; the sync then pulls GymMaster's own record of the visit.
        const date = toLocalDateString(new Date());
        await upsertEvidence(db, { date, source: 'gymmaster', kind: 'visit', runType: null, externalId: `door-${date}`, durationMin: null, distanceKm: null });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setOutcome({ kind: 'in' });
        sync();
        return;
      }
      await Linking.openURL(data);
      setOutcome({ kind: 'handed-off', reason: `GymMaster replied ${reply.status}: ${reply.body.slice(0, 600) || '(empty)'}` });
    } catch (caught) {
      // Titan's own try failed before GymMaster could answer (no login, refused login, no signal):
      // the official app may still get the member in.
      const reason = caught instanceof Error ? caught.message : String(caught);
      try {
        await Linking.openURL(data);
        setOutcome({ kind: 'handed-off', reason });
      } catch {
        setOutcome({ kind: 'error', message: reason });
      }
    }
  };

  if (!permission) return null;
  if (!permission.granted) {
    return (
      <View style={{ gap: space.md }}>
        <Text>Titan needs the camera to read the door screen’s code.</Text>
        <Button label="Allow camera" onPress={requestPermission} />
        <Button label="Cancel" variant="secondary" onPress={onClose} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, gap: space.md }}>
      {outcome ? (
        <View style={{ flex: 1, gap: space.sm, justifyContent: 'center' }} accessibilityLiveRegion="polite">
          <Text variant="display" size="lg">
            {outcome.kind === 'working' ? 'Checking in…' : outcome.kind === 'in' ? 'You’re in' : outcome.kind === 'handed-off' ? 'Opened the gym app' : 'Didn’t work'}
          </Text>
          {outcome.kind === 'handed-off' && <Text tone="muted" selectable>{outcome.reason}</Text>}
          {outcome.kind === 'error' && <Text selectable>{outcome.message}</Text>}
        </View>
      ) : (
        <View style={{ flex: 1, overflow: 'hidden' }}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => onScan(data)}
          />
        </View>
      )}
      <Button
        label={outcome && outcome.kind !== 'working' ? 'Done' : 'Cancel'}
        variant="secondary"
        onPress={onClose}
      />
    </View>
  );
};
