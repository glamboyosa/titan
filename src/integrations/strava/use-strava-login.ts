import { makeRedirectUri, useAuthRequest } from 'expo-auth-session';
import { maybeCompleteAuthSession } from 'expo-web-browser';

import { exchangeStravaCode, stravaCredentials } from '@/integrations/strava';

// Closes the OAuth popup when Strava redirects back on web.
maybeCompleteAuthSession();

const discovery = { authorizationEndpoint: 'https://www.strava.com/oauth/mobile/authorize' };

/**
 * Strava only accepts redirects to its callback domain or `localhost`, so the native redirect
 * uses `localhost` as its host. On web it returns to the Settings page.
 */
const redirectUri = makeRedirectUri({ native: 'titan://localhost/strava', path: 'settings' });

/**
 * Opens Strava's consent screen and stores the tokens it grants. Resolves true once connected,
 * false if the user backs out.
 */
export const useStravaLogin = () => {
  const [request, , promptAsync] = useAuthRequest(
    {
      // Empty only in a build without credentials, where `login` throws before using it.
      clientId: process.env.EXPO_PUBLIC_STRAVA_CLIENT_ID ?? '',
      redirectUri,
      // Strava reads a comma-separated scope and expo-auth-session joins with spaces, so keep one entry.
      scopes: ['activity:read_all'],
      // Strava does not support PKCE.
      usePKCE: false,
      extraParams: { approval_prompt: 'auto' },
    },
    discovery,
  );

  const login = async () => {
    stravaCredentials();
    // promptAsync checks the returned state against the request before reporting success.
    const result = await promptAsync();
    if (result.type === 'error') throw new Error(result.error?.message ?? 'Strava login failed');
    if (result.type !== 'success') return false;
    // The consent screen lets the user untick private activities, which leaves a token that can't list them.
    if (!result.params.scope?.split(',').includes('activity:read_all')) {
      throw new Error('Strava needs access to all activities, including private ones');
    }
    await exchangeStravaCode(result.params.code);
    return true;
  };

  return { ready: request !== null, login };
};
