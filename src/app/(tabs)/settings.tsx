import { useCallback, useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { TextInput, View } from 'react-native';

import { hasOpenAIKey, removeOpenAIKey, saveOpenAIKey } from '@/ai/openai-key';
import { Screen } from '@/components/screen';
import { Button } from '@/components/ui/button';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { connectGarmin, disconnectGarmin, isGarminConnected } from '@/integrations/garmin';
import { connectGymMaster, disconnectGymMaster, isGymMasterConnected } from '@/integrations/gymmaster';
import { disconnectStrava, isStravaConnected } from '@/integrations/strava';
import { useStravaLogin } from '@/integrations/strava/use-strava-login';
import { useTheme } from '@/theme/theme-provider';
import { border, fonts, space } from '@/theme/tokens';

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong');

/** Runs one connect attempt at a time and keeps its error next to the controls that caused it. */
const useAttempt = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, attempt };
};

type ConnectionProps = {
  name: string;
  isConnected: () => Promise<boolean>;
  disconnect: () => Promise<void>;
  /** What the phone stores: a login connects, a key is only set. */
  credential?: 'login' | 'key';
  /** Renders the connect controls; call `onConnected` once credentials are stored. */
  children: (onConnected: () => void) => ReactNode;
};

const Connection = ({ name, isConnected, disconnect, credential = 'login', children }: ConnectionProps) => {
  const { colors } = useTheme();
  const [connected, setConnected] = useState<boolean | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { busy, error, attempt } = useAttempt();

  useEffect(() => {
    attempt(async () => setConnected(await isConnected()));
  }, [attempt, isConnected]);

  const copy =
    credential === 'key'
      ? { on: 'Key set', off: 'No key', remove: 'Remove key' }
      : { on: 'Connected', off: 'Not connected', remove: 'Disconnect' };
  const status = connected === null ? 'Checking' : connected ? copy.on : copy.off;

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="display" size="md">
          {name}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ width: 8, height: 8, backgroundColor: connected ? colors.run : colors.rule }} />
          <Text variant="label" tone={connected ? 'run' : 'muted'}>
            {status}
          </Text>
        </View>
      </View>
      {connected === false && children(() => setConnected(true))}
      {connected &&
        (confirming ? (
          <View style={{ gap: space.sm }}>
            <Text>Forget the {name} {credential} on this phone?</Text>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label={copy.remove}
                  disabled={busy}
                  onPress={() =>
                    attempt(async () => {
                      await disconnect();
                      setConfirming(false);
                      setConnected(false);
                    })
                  }
                />
              </View>
            </View>
          </View>
        ) : (
          <Button label={copy.remove} variant="secondary" onPress={() => setConfirming(true)} />
        ))}
      <ErrorText error={error} />
    </View>
  );
};

const Field = ({ label, ...input }: { label: string } & ComponentProps<typeof TextInput>) => {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={colors.muted}
        style={{
          minHeight: 52,
          paddingHorizontal: space.md,
          borderWidth: border.heavy,
          borderColor: colors.ink,
          color: colors.ink,
          fontFamily: fonts.body,
          // 16 keeps iOS Safari from zooming the page when the field takes focus.
          fontSize: 16,
        }}
        {...input}
      />
    </View>
  );
};

const ErrorText = ({ error }: { error: string | null }) =>
  error ? <Text accessibilityLiveRegion="polite">{error}</Text> : null;

const StravaConnect = ({ onConnected }: { onConnected: () => void }) => {
  const { ready, login } = useStravaLogin();
  const { busy, error, attempt } = useAttempt();
  return (
    <View style={{ gap: space.sm }}>
      <Button
        label={busy ? 'Connecting…' : 'Connect'}
        forward={!busy}
        disabled={!ready || busy}
        onPress={() =>
          attempt(async () => {
            if (await login()) onConnected();
          })
        }
      />
      <ErrorText error={error} />
    </View>
  );
};

const GarminConnect = ({ onConnected }: { onConnected: () => void }) => {
  const [apiKey, setApiKey] = useState('');
  const { busy, error, attempt } = useAttempt();
  const ready = apiKey.trim() !== '' && !busy;
  const submit = () =>
    ready &&
    attempt(async () => {
      await connectGarmin(apiKey.trim());
      onConnected();
    });
  return (
    <View style={{ gap: space.md }}>
      <Field
        label="Personal API key"
        value={apiKey}
        onChangeText={setApiKey}
        secureTextEntry
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <Button
        label={busy ? 'Connecting…' : 'Connect'}
        forward={!busy}
        disabled={!ready}
        onPress={submit}
      />
      <ErrorText error={error} />
    </View>
  );
};

const GymMasterConnect = ({ onConnected }: { onConnected: () => void }) => {
  const [subdomain, setSubdomain] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, attempt } = useAttempt();
  const ready = subdomain.trim() !== '' && email.trim() !== '' && password !== '' && !busy;
  const submit = () =>
    ready &&
    attempt(async () => {
      await connectGymMaster({ subdomain: subdomain.trim(), email: email.trim(), password });
      onConnected();
    });
  return (
    <View style={{ gap: space.md }}>
      <Field label="Gym subdomain" value={subdomain} onChangeText={setSubdomain} returnKeyType="next" />
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="next"
      />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <Button
        label={busy ? 'Connecting…' : 'Connect'}
        forward={!busy}
        disabled={!ready}
        onPress={submit}
      />
      <ErrorText error={error} />
    </View>
  );
};

const OpenAIKeyField = ({ onConnected }: { onConnected: () => void }) => {
  const [apiKey, setApiKey] = useState('');
  const { busy, error, attempt } = useAttempt();
  const ready = apiKey.trim() !== '' && !busy;
  const submit = () =>
    ready &&
    attempt(async () => {
      await saveOpenAIKey(apiKey.trim());
      onConnected();
    });
  return (
    <View style={{ gap: space.md }}>
      <Field
        label="API key"
        value={apiKey}
        onChangeText={setApiKey}
        secureTextEntry
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <Button label="Save key" disabled={!ready} onPress={submit} />
      <ErrorText error={error} />
    </View>
  );
};

const SettingsScreen = () => (
  <Screen title="Settings">
    <Text variant="label" accessibilityRole="header">
      Connections
    </Text>
    <Connection name="Strava" isConnected={isStravaConnected} disconnect={disconnectStrava}>
      {(onConnected) => <StravaConnect onConnected={onConnected} />}
    </Connection>
    <Rule />
    <Connection name="Garmin" isConnected={isGarminConnected} disconnect={disconnectGarmin}>
      {(onConnected) => <GarminConnect onConnected={onConnected} />}
    </Connection>
    <Rule />
    <Connection name="GymMaster" isConnected={isGymMasterConnected} disconnect={disconnectGymMaster}>
      {(onConnected) => <GymMasterConnect onConnected={onConnected} />}
    </Connection>
    <Rule />
    <Connection name="OpenAI" credential="key" isConnected={hasOpenAIKey} disconnect={removeOpenAIKey}>
      {(onConnected) => <OpenAIKeyField onConnected={onConnected} />}
    </Connection>
  </Screen>
);

export default SettingsScreen;
