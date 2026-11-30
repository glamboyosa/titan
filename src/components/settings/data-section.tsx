import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { exportBackup } from '@/data/backup';
import { toLocalDate } from '@/data/schedule';
import { space } from '@/theme/tokens';

/** Saves the training history as one JSON file and opens the share sheet (AirDrop, Files, Mail). */
export const DataSection = () => {
  const db = useSQLiteContext();
  const [status, setStatus] = useState<string>();
  const [busy, setBusy] = useState(false);

  const exportData = async () => {
    setBusy(true);
    setStatus(undefined);
    try {
      const backup = await exportBackup(db);
      const text = JSON.stringify(backup);
      const name = `titan-export-${toLocalDate(new Date())}.json`;
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        link.download = name;
        link.click();
      } else {
        const file = new File(Paths.cache, name);
        file.write(text);
        await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
      }
      setStatus(`${backup.tables.set_logs.length} sets and ${backup.tables.evidence.length} activities exported.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <Text variant="label" accessibilityRole="header">
        Data
      </Text>
      <Text tone="muted">Your plans, sets, runs, gym visits and away dates as one file. Logins aren&apos;t included.</Text>
      <Button label={busy ? 'Exporting…' : 'Export data'} variant="secondary" disabled={busy} onPress={exportData} />
      {status && <Text accessibilityLiveRegion="polite">{status}</Text>}
    </View>
  );
};
