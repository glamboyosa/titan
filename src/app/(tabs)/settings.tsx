import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, TextInput, View } from 'react-native';

import { openAIKeyEnding, removeOpenAIKey, saveOpenAIKey } from '@/ai/openai-key';
import { LoginSheet, type LoginPage } from '@/components/login-sheet';
import { NotificationSettingsSection } from '@/components/notification-settings';
import { Screen } from '@/components/screen';
import { DataSection } from '@/components/settings/data-section';
import { SiteSection } from '@/components/settings/site-section';
import { WalkingSection } from '@/components/settings/walking-section';
import { Button } from '@/components/ui/button';
import { Rule } from '@/components/ui/rule';
import { Text } from '@/components/ui/text';
import { getSyncRun, type SyncRun } from '@/data/db';
import { formatDay } from '@/data/schedule';
import type { ConnectionStatus } from '@/integrations/connection';
import { connectGarmin, disconnectGarmin, findGarminTicket, garminSignInUrl, garminStatus } from '@/integrations/garmin';
import { sendSessionsToGarmin, sendWalksToGarmin } from '@/integrations/garmin/send';
import { logSync } from '@/integrations/sync-log';
import {
  connectGymMaster,
  disconnectGymMaster,
  gymMasterSignInUrl,
  gymMasterStatus,
  gymMasterSubdomain,
  isGymMasterSignedIn,
  readGymMasterForm,
} from '@/integrations/gymmaster';
import {
  connectStrava,
  disconnectStrava,
  isStravaDetour,
  parseStravaRedirect,
  stravaAuthorizeUrl,
  stravaStatus,
  type StravaRedirect,
} from '@/integrations/strava';
import { canUseBrowserSignIn, signInWithBrowser } from '@/integrations/strava/sign-in';
import { toLocalDateString, type ActivitySource } from '@/integrations/types';
import { useSync } from '@/hooks/use-sync';
import { useTheme } from '@/theme/theme-provider';
import { border, fonts, space } from '@/theme/tokens';

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong');

/** Runs one action at a time and keeps its error next to the controls that caused it. */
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

const statusLabels: Record<ConnectionStatus, string> = {
  connected: 'Connected',
  expired: 'Signed out',
  disconnected: 'Not connected',
};

const formatRunTime = (iso: string) => {
  const date = new Date(iso);
  const day = toLocalDateString(date);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return `${day === toLocalDateString(new Date()) ? 'today' : formatDay(day)} ${time}`;
};

/** The status line: the last good sync and what it imported, then a newer failure if there is one. */
const syncLabel = (run: SyncRun | null) => {
  const synced = run?.syncedAt
    ? `Synced ${formatRunTime(run.syncedAt)}, ${run.imported} ${run.imported === 1 ? 'item' : 'items'}`
    : 'Not synced yet';
  return run?.failedAt && run.error ? `${synced}. Last sync failed ${formatRunTime(run.failedAt)}: ${run.error}` : synced;
};

type ConnectionProps<T> = {
  source: ActivitySource;
  name: string;
  status: () => Promise<ConnectionStatus>;
  disconnect: () => Promise<void>;
  /** The service's sign-in page. Throws when the app can't build it, such as a bad gym subdomain. */
  signInUrl: () => string;
  capture: (page: LoginPage) => T | null;
  /** Stores what the sign-in yielded; throws if the service won't accept it. */
  connect: (value: T) => Promise<void>;
  /** Hands `capture` the sign-in page's form fields (GymMaster keeps the login itself). */
  withForms?: boolean;
  isDetour?: (url: string) => boolean;
  /** Runs the sign-in outside the login sheet, resolving with its result or null if abandoned. */
  signInWith?: (url: string) => Promise<T | null>;
  /** Fields the sign-in page needs first, shown while signed out. */
  children?: ReactNode;
  /** Shown while connected. `reload` re-reads the status and last sync after the action runs. */
  connectedAction?: (reload: () => Promise<void>) => ReactNode;
};

const Connection = <T,>({
  source,
  name,
  status,
  disconnect,
  signInUrl,
  capture,
  connect,
  withForms,
  isDetour,
  signInWith,
  children,
  connectedAction,
}: ConnectionProps<T>) => {
  const db = useSQLiteContext();
  const { colors } = useTheme();
  const [current, setCurrent] = useState<ConnectionStatus | null>(null);
  const [syncRun, setSyncRun] = useState<SyncRun | null>(null);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { busy, error, attempt } = useAttempt();
  const { syncFresh } = useSync();

  const load = useCallback(async () => {
    setCurrent(await status());
    setSyncRun(await getSyncRun(db, source));
  }, [db, source, status]);

  // Sync on Today can expire a session, so the status is re-read whenever Settings comes into view.
  useFocusEffect(
    useCallback(() => {
      attempt(load);
    }, [attempt, load]),
  );

  // A new login pulls its history straight away rather than at the next app open.
  const afterSignIn = async () => {
    await load();
    await syncFresh();
    await load();
  };

  const onCapture = (value: T) => {
    setSheetUrl(null);
    attempt(async () => {
      await connect(value);
      await afterSignIn();
    });
  };

  const openSignIn = () =>
    attempt(async () => {
      if (!signInWith) {
        setSheetUrl(signInUrl());
        return;
      }
      const value = await signInWith(signInUrl());
      if (value === null) return;
      await connect(value);
      await afterSignIn();
    });

  const connected = current === 'connected';

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="display" size="md">
          {name}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ width: 8, height: 8, backgroundColor: connected ? colors.run : current === 'expired' ? colors.accent : colors.rule }} />
          <Text variant="label" tone={connected ? 'run' : 'muted'}>
            {current ? statusLabels[current] : 'Checking'}
          </Text>
        </View>
      </View>
      {connected && <Text tone="muted">{syncLabel(syncRun)}</Text>}
      {connected && connectedAction?.(load)}
      {(current === 'disconnected' || current === 'expired') && (
        <>
          {current === 'expired' && <Text tone="muted">{name} stopped accepting Titan’s login.</Text>}
          {children}
          <Button
            label={busy ? 'Connecting…' : current === 'expired' ? 'Sign in again' : 'Connect'}
            forward={!busy}
            disabled={busy}
            onPress={openSignIn}
          />
        </>
      )}
      {(connected || current === 'expired') &&
        (confirming ? (
          <View style={{ gap: space.sm }}>
            <Text>Forget the {name} login on this phone?</Text>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <Button label="Cancel" variant="secondary" onPress={() => setConfirming(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label="Disconnect"
                  disabled={busy}
                  onPress={() =>
                    attempt(async () => {
                      await disconnect();
                      setConfirming(false);
                      await load();
                    })
                  }
                />
              </View>
            </View>
          </View>
        ) : (
          <Button label="Disconnect" variant="secondary" onPress={() => setConfirming(true)} />
        ))}
      {error && <Text accessibilityLiveRegion="polite">{error}</Text>}
      <LoginSheet
        title={name}
        url={sheetUrl}
        capture={capture}
        withForms={withForms}
        isDetour={isDetour}
        onCapture={onCapture}
        onClose={() => setSheetUrl(null)}
      />
    </View>
  );
};

const captureStrava = ({ url }: LoginPage) => parseStravaRedirect(url);

const connectWithRedirect = async (redirect: StravaRedirect) => {
  if ('error' in redirect) throw new Error(redirect.error);
  await connectStrava(redirect.code);
};

// Set per build (EAS env var, or `.env` locally) so the gym's portal never appears in this public repo.
const buildSubdomain = process.env.EXPO_PUBLIC_GYMMASTER_SUBDOMAIN?.trim() || null;

/**
 * Pulls Garmin's latest, sends it the Titan sessions and walks done without the watch, then pulls
 * again so they show as Garmin activities. Sending waits for a clean pull, or every session would look
 * missing from Garmin.
 */
const GarminSync = ({ reload }: { reload: () => Promise<void> }) => {
  const db = useSQLiteContext();
  const { syncFresh } = useSync();
  const { busy, error, attempt } = useAttempt();
  const [result, setResult] = useState<string | null>(null);

  const run = () =>
    attempt(async () => {
      setResult(null);
      if ((await syncFresh()).includes('garmin')) throw new Error('Couldn’t reach Garmin. Nothing was sent');
      // Sessions and walks are sent one after the other, so they never refresh Garmin's login at
      // the same time, and separately, so one failing doesn't hold back the other.
      const [sessions] = await Promise.allSettled([sendSessionsToGarmin(db)]);
      const [walks] = await Promise.allSettled([sendWalksToGarmin(db)]);
      for (const [name, outcome] of [['sessions', sessions], ['walks', walks]] as const) {
        if (outcome.status === 'rejected') logSync('garmin', `sending ${name} failed: ${errorMessage(outcome.reason)}`);
      }
      const sent = sessions.status === 'fulfilled' ? sessions.value : [];
      const walkCount = walks.status === 'fulfilled' ? walks.value : 0;
      if (sent.length + walkCount > 0) await syncFresh();
      await reload();
      const parts = [
        sent.length > 0 && `${sent.length} ${sent.length === 1 ? 'session' : 'sessions'} (${sent.map(formatDay).join(', ')})`,
        walkCount > 0 && `${walkCount} ${walkCount === 1 ? 'walk' : 'walks'}`,
      ].filter(Boolean);
      const failures = [sessions.status === 'rejected' && 'sessions', walks.status === 'rejected' && 'walks'].filter(Boolean);
      setResult(
        [
          parts.length > 0 ? `Sent ${parts.join(' and ')}` : failures.length === 0 && 'Garmin is up to date',
          failures.length > 0 && `Couldn’t send ${failures.join(' or ')}. Try again later`,
        ]
          .filter(Boolean)
          .join('. '),
      );
    });

  return (
    <>
      <Button label={busy ? 'Syncing…' : 'Sync with Garmin'} variant="secondary" disabled={busy} onPress={run} />
      {(error ?? result) && <Text accessibilityLiveRegion="polite">{error ?? result}</Text>}
    </>
  );
};

const GymMasterConnection = () => {
  const { colors } = useTheme();
  const [subdomain, setSubdomain] = useState(buildSubdomain ?? '');

  // Without a build subdomain, signing in again reuses the one typed last time.
  useEffect(() => {
    if (buildSubdomain) return;
    gymMasterSubdomain().then((stored) => stored && setSubdomain(stored));
  }, []);

  // The login form's latest fields, kept until the portal shows it accepted them.
  const submitted = useRef<{ email: string; password: string } | null>(null);
  // Hosts come back lowercased in URLs, so the subdomain is compared and stored that way.
  const trimmed = subdomain.trim().toLowerCase();

  const capture = ({ url, form }: LoginPage) => {
    if (form) submitted.current = readGymMasterForm(form) ?? submitted.current;
    if (!isGymMasterSignedIn(url, trimmed)) return null;
    // Signed in without a form Titan could read: stop rather than leave the sheet open.
    return submitted.current ?? new Error('Titan could not read the GymMaster login form');
  };

  return (
    <Connection
      source="gymmaster"
      name="GymMaster"
      status={gymMasterStatus}
      disconnect={disconnectGymMaster}
      signInUrl={() => {
        submitted.current = null;
        return gymMasterSignInUrl(trimmed);
      }}
      capture={capture}
      withForms
      connect={async (login) => {
        if (login instanceof Error) throw login;
        await connectGymMaster({ subdomain: trimmed, ...login });
      }}>
      {!buildSubdomain && (
        <View style={{ gap: space.xs }}>
          <Text variant="label">Gym subdomain</Text>
          <TextInput
            accessibilityLabel="Gym subdomain"
            value={subdomain}
            onChangeText={setSubdomain}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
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
          />
        </View>
      )}
    </Connection>
  );
};

/**
 * The OpenAI key for block generation. A saved key only ever shows its last four characters; the
 * full text is visible only in the field while a new key is typed or pasted.
 */
const OpenAIKey = () => {
  const { colors } = useTheme();
  // undefined while checking, null when no key is saved.
  const [ending, setEnding] = useState<string | null>();
  const [mode, setMode] = useState<'view' | 'replacing' | 'removing'>('view');
  const [apiKey, setApiKey] = useState('');
  const { busy, error, attempt } = useAttempt();

  useEffect(() => {
    attempt(async () => {
      try {
        setEnding(await openAIKeyEnding());
      } catch (caught) {
        // An unreadable store still lets a key be saved.
        setEnding(null);
        throw caught;
      }
    });
  }, [attempt]);

  // A key typed but not saved never waits on screen, or in the app switcher, for a return visit.
  useFocusEffect(
    useCallback(
      () => () => {
        setApiKey('');
        setMode('view');
      },
      [],
    ),
  );

  const ready = apiKey.trim() !== '' && !busy;
  const save = () =>
    ready &&
    attempt(async () => {
      await saveOpenAIKey(apiKey.trim());
      setApiKey('');
      setMode('view');
      setEnding(await openAIKeyEnding());
    });

  const saved = typeof ending === 'string';
  const entering = ending === null || mode === 'replacing';

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="display" size="md">
          OpenAI
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <View style={{ width: 8, height: 8, backgroundColor: saved ? colors.run : colors.rule }} />
          <Text variant="label" tone={saved ? 'run' : 'muted'}>
            {ending === undefined ? 'Checking' : saved ? 'Key set' : 'No key'}
          </Text>
        </View>
      </View>
      {/* After a failed read the error shows instead: a key may be saved but unreadable. */}
      {ending === null && !error && <Text tone="muted">No OpenAI key is saved on this phone.</Text>}
      {saved && (
        <Text accessibilityLabel={`Key saved, ending in ${ending.split('').join(' ')}`}>
          Key saved · <Text numeric>••••{ending}</Text>
        </Text>
      )}
      {entering && (
        <>
          <View style={{ gap: space.xs }}>
            <Text variant="label">{saved ? 'New API key' : 'API key'}</Text>
            {/* Shown as typed so a paste can be checked; it is cleared once saved. */}
            <TextInput
              accessibilityLabel={saved ? 'New OpenAI API key' : 'OpenAI API key'}
              value={apiKey}
              onChangeText={setApiKey}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              spellCheck={false}
              importantForAutofill="no"
              textContentType="none"
              // Shown as typed, but Android keyboards still must not learn it.
              keyboardType={Platform.OS === 'android' ? 'visible-password' : 'default'}
              returnKeyType="done"
              onSubmitEditing={save}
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
            />
          </View>
          <Button label="Save key" disabled={!ready} onPress={save} />
          {saved && (
            <Button
              label="Cancel"
              variant="secondary"
              onPress={() => {
                setApiKey('');
                setMode('view');
              }}
            />
          )}
        </>
      )}
      {saved && mode === 'removing' && (
        <View style={{ gap: space.sm }}>
          <Text>Forget the OpenAI key on this phone?</Text>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Button label="Cancel" variant="secondary" onPress={() => setMode('view')} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label="Remove key"
                disabled={busy}
                onPress={() =>
                  attempt(async () => {
                    await removeOpenAIKey();
                    setMode('view');
                    setEnding(null);
                  })
                }
              />
            </View>
          </View>
        </View>
      )}
      {saved && mode === 'view' && (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Button label="Replace" variant="secondary" onPress={() => setMode('replacing')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Remove" variant="secondary" onPress={() => setMode('removing')} />
          </View>
        </View>
      )}
      {error && <Text accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  );
};

const SettingsScreen = () => (
  <Screen title="Settings">
    <Text variant="label" accessibilityRole="header">
      Connections
    </Text>
    <Connection
      source="strava"
      name="Strava"
      status={stravaStatus}
      disconnect={disconnectStrava}
      signInUrl={stravaAuthorizeUrl}
      capture={captureStrava}
      isDetour={isStravaDetour}
      signInWith={canUseBrowserSignIn ? signInWithBrowser : undefined}
      connect={connectWithRedirect}
    />
    <Rule />
    <Connection
      source="garmin"
      name="Garmin"
      status={garminStatus}
      disconnect={disconnectGarmin}
      signInUrl={() => garminSignInUrl}
      capture={findGarminTicket}
      connect={connectGarmin}
      connectedAction={(reload) => <GarminSync reload={reload} />}
    />
    <Rule />
    <GymMasterConnection />
    <Rule weight="heavy" />
    <Text variant="label" accessibilityRole="header">
      AI
    </Text>
    <OpenAIKey />
    <Rule weight="heavy" />
    <WalkingSection />
    <Rule weight="heavy" />
    <Text variant="label" accessibilityRole="header">
      Notifications
    </Text>
    <NotificationSettingsSection />
    <Rule weight="heavy" />
    <SiteSection />
    <Rule weight="heavy" />
    <DataSection />
  </Screen>
);

export default SettingsScreen;
