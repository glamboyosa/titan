import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Platform, TextInput, View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { requestSiteSync } from '@/hooks/use-site-sync';
import { removeSiteToken, saveSiteToken, siteTokenSource, syncWithSite } from '@/integrations/site';
import { useTheme } from '@/theme/theme-provider';
import { border, fonts, space } from '@/theme/tokens';

/**
 * The token that lets this phone share its history with the other phones and publish the
 * homepage summary through glamboyosa.xyz. It matches TITAN_SYNC_TOKEN on the website.
 */
export const SiteSection = () => {
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const [source, setSource] = useState<'saved' | 'built-in' | null>();
  const [token, setToken] = useState('');
  const [status, setStatus] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    siteTokenSource().then(setSource);
  }, []);

  const syncNow = async () => {
    setBusy(true);
    setStatus(undefined);
    const error = await requestSiteSync(() => syncWithSite(db));
    setStatus(error === undefined ? 'A sync is already running.' : error ?? 'Synced with glamboyosa.xyz.');
    setBusy(false);
  };

  const save = async () => {
    await saveSiteToken(token.trim());
    setToken('');
    setSource('saved');
    await syncNow();
  };

  const remove = async () => {
    await removeSiteToken();
    setSource(await siteTokenSource());
    setStatus(undefined);
  };

  return (
    <View style={{ gap: space.md }}>
      <Text variant="label" accessibilityRole="header">
        Website
      </Text>
      <Text tone="muted">Shares your history between phones and updates the training section on glamboyosa.xyz.</Text>
      {source === null && (
        <View style={{ gap: space.xs }}>
          <Text variant="label">Sync token</Text>
          <TextInput
            accessibilityLabel="Website sync token"
            value={token}
            onChangeText={setToken}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="no"
            textContentType="none"
            returnKeyType="done"
            onSubmitEditing={save}
            style={{
              minHeight: 52,
              paddingHorizontal: space.md,
              borderWidth: border.heavy,
              borderColor: colors.ink,
              color: colors.ink,
              fontFamily: fonts.body,
              fontSize: 16,
            }}
          />
          <Button label="Save token" disabled={token.trim().length < 16} onPress={save} />
        </View>
      )}
      {source && (
        <Button label={busy ? 'Syncing…' : 'Sync now'} variant="secondary" disabled={busy || Platform.OS === 'web'} onPress={syncNow} />
      )}
      {source === 'saved' && <Button label="Remove token" variant="secondary" disabled={busy} onPress={remove} />}
      {status && <Text accessibilityLiveRegion="polite">{status}</Text>}
    </View>
  );
};
