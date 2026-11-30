import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { openAuthSessionAsync } from 'expo-web-browser';

import { parseStravaRedirect, stravaRedirectUri, type StravaRedirect } from '@/integrations/strava';

/**
 * Whether Strava's sign-in can run in the system browser sheet. On iOS it always can: the sheet
 * catches the `titan://` redirect itself, even in Expo Go, which doesn't register the scheme. On
 * Android the redirect has to reopen the app, which only a Titan build can do, so Expo Go on
 * Android falls back to the in-app login sheet.
 */
export const canUseBrowserSignIn =
  Platform.OS === 'ios' ||
  (Platform.OS === 'android' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient);

/**
 * Opens Strava's consent page in the system browser sheet (real Safari or Chrome, with the
 * user's existing Strava session and working Google sign-in) and resolves with what Strava sent
 * back, or null if the user closed the sheet.
 */
export const signInWithBrowser = async (url: string): Promise<StravaRedirect | null> => {
  const result = await openAuthSessionAsync(url, stravaRedirectUri);
  if (result.type !== 'success') return null;
  return parseStravaRedirect(result.url) ?? { error: 'Strava sent back an unexpected address' };
};
