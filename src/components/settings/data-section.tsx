import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { exportBackup, mergeBackup, parseBackup } from '@/data/backup';
import { notifyHistoryChanged, syncSettled } from '@/hooks/use-sync';
import { toLocalDate } from '@/data/schedule';
import { space } from '@/theme/tokens';

/**
 * Moves the training history between phones: export saves it as one JSON file and opens the share
 * sheet; import adds another phone's file to this one, keeping what's already here.
 */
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

  const importData = async () => {
    const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true });
    if (picked.canceled) return;
    setBusy(true);
    setStatus(undefined);
    try {
      const backup = parseBackup(await new File(picked.assets[0].uri).text());
      // Coming back from the picker starts a sync; its writes would hit the import's locked database.
      await syncSettled();
      const added = await mergeBackup(db, backup);
      setStatus(`${added.sets} sets and ${added.activities} activities added.`);
      notifyHistoryChanged();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Import failed.');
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
      <Button label={busy ? 'Working…' : 'Export data'} variant="secondary" disabled={busy} onPress={exportData} />
      {Platform.OS !== 'web' && <Button label="Import from another phone" variant="secondary" disabled={busy} onPress={importData} />}
      {status && <Text accessibilityLiveRegion="polite">{status}</Text>}
    </View>
  );
};
