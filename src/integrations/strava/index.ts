import { connectionStore, SignInExpiredError } from '@/integrations/connection';
import { logSync } from '@/integrations/sync-log';
import type { ActivityKind, ExternalActivity } from '@/integrations/types';

type StravaToken = { accessToken: string; refreshToken: string; expiresAt: number };

type StravaActivity = {
  id: number;
  sport_type: string;
  start_date_local: string;
  moving_time: number;
  distance: number;
};

const store = connectionStore<StravaToken>('strava');
const apiUrl = 'https://www.strava.com/api/v3';
const pageSize = 200;
// Refresh an hour early, as gbs does, so a pull never starts with a token about to lapse.
const refreshMarginSec = 3600;
// Strava accepts any scheme whose host is `localhost`. Neither sign-in path loads this address:
// the system browser sheet hands it straight back to Titan, and the login sheet stops before it.
export const stravaRedirectUri = 'titan://localhost/strava';
const scope = 'activity:read_all';

/** The Strava app credentials, inlined from EXPO_PUBLIC_ env vars at build time. */
export const stravaCredentials = () => {
  const clientId = process.env.EXPO_PUBLIC_STRAVA_CLIENT_ID;
  const clientSecret = process.env.EXPO_PUBLIC_STRAVA_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('This build has no Strava client credentials');
  return { clientId, clientSecret };
};

/**
 * Strava's consent page, which hands back an authorization code on `stravaRedirectUri`. This is the web
 * flow: `/oauth/mobile/authorize` is a universal link that opens the Strava app instead.
 */
export const stravaAuthorizeUrl = () => {
  const params = new URLSearchParams({
    client_id: stravaCredentials().clientId,
    redirect_uri: stravaRedirectUri,
    response_type: 'code',
    approval_prompt: 'auto',
    scope,
  });
  return `https://www.strava.com/oauth/authorize?${params.toString()}`;
};

// Pages Strava's sign-in and consent steps use. "Sign in with Google" returns through /o_auth.
const signInPaths = ['/login', '/session', '/oauth/', '/o_auth/', '/register', '/api/'];

/**
 * True for a Strava page outside sign-in and consent, such as the dashboard or a legal page,
 * where Strava can land after login instead of returning to the consent page.
 */
export const isStravaDetour = (url: string) => {
  const match = url.match(/^https:\/\/(?:www\.)?strava\.com(\/[^?#]*)?(?:[?#]|$)/);
  if (!match) return false;
  const path = match[1] ?? '/';
  return !signInPaths.some((prefix) => path.startsWith(prefix));
};

export type StravaRedirect = { code: string } | { error: string };

/** Reads Strava's redirect back to Titan; null for any other page the login passes through. */
export const parseStravaRedirect = (url: string): StravaRedirect | null => {
  if (!url.startsWith(`${stravaRedirectUri}?`)) return null;
  const params = new URLSearchParams(url.slice(stravaRedirectUri.length + 1));
  const error = params.get('error');
  if (error === 'access_denied') return { error: 'Strava access was declined' };
  if (error) return { error: `Strava login failed: ${error}` };
  const code = params.get('code');
  if (!code) return { error: 'Strava sent no authorization code' };
  // The consent page lets the user untick private activities, which leaves a token that can't list them.
  if (!params.get('scope')?.split(',').includes(scope)) {
    return { error: 'Strava needs access to all activities, including private ones' };
  }
  return { code };
};

const requestToken = async (params: Record<string, string>): Promise<StravaToken> => {
  const { clientId, clientSecret } = stravaCredentials();
  const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params });
  const response = await fetch(`${apiUrl}/oauth/token`, { method: 'POST', body });
  // Strava answers a revoked or reused refresh token with 400 or 401.
  if (params.grant_type === 'refresh_token' && (response.status === 400 || response.status === 401)) {
    await store.expire();
    throw new SignInExpiredError('Strava');
  }
  if (!response.ok) throw new Error(`Strava token request failed with ${response.status}`);
  const json = await response.json();
  if (
    typeof json.access_token !== 'string' ||
    typeof json.refresh_token !== 'string' ||
    typeof json.expires_at !== 'number'
  ) {
    throw new Error('Strava token response is missing fields');
  }
  // Strava rotates refresh tokens, so the returned one always replaces the stored one.
  const token = { accessToken: json.access_token, refreshToken: json.refresh_token, expiresAt: json.expires_at };
  await store.write(token);
  return token;
};

/** Trades the authorization code from the redirect for tokens and stores them. */
export const connectStrava = async (code: string) => {
  await requestToken({ code, grant_type: 'authorization_code' });
};

const refresh = (token: StravaToken) => requestToken({ grant_type: 'refresh_token', refresh_token: token.refreshToken });

const getToken = async (): Promise<StravaToken> => {
  const token = await store.read();
  if (!token) throw new Error('Strava is not connected');
  const nowSec = Math.floor(Date.now() / 1000);
  if (token.expiresAt > nowSec + refreshMarginSec) return token;
  return refresh(token);
};

export const stravaStatus = store.status;

export const isStravaConnected = store.isConnected;

/**
 * Forgets the stored tokens. It does not call Strava's deauthorize endpoint: that revokes every
 * token for the athlete and app, and the app is shared with gbs.
 */
export const disconnectStrava = store.clear;

const stravaKinds: Record<string, ActivityKind> = {
  WeightTraining: 'strength',
  Crossfit: 'strength',
  Run: 'run',
  TrailRun: 'run',
  VirtualRun: 'run',
  Walk: 'walk',
  Hike: 'walk',
  Ride: 'ride',
  VirtualRide: 'ride',
  EBikeRide: 'ride',
  GravelRide: 'ride',
  MountainBikeRide: 'ride',
};

export const normalizeStravaActivity = (activity: StravaActivity): ExternalActivity => ({
  source: 'strava',
  externalId: String(activity.id),
  // Strava appends `Z` to local times even though they carry no zone.
  startedAt: activity.start_date_local.replace(/Z$/, ''),
  kind: stravaKinds[activity.sport_type] ?? 'other',
  durationMin: Math.round(activity.moving_time / 60),
  distanceKm: activity.distance > 0 ? activity.distance / 1000 : undefined,
});

const isStravaActivity = (value: unknown): value is StravaActivity => {
  const activity = value as StravaActivity;
  return (
    typeof activity?.id === 'number' &&
    typeof activity.sport_type === 'string' &&
    typeof activity.start_date_local === 'string' &&
    typeof activity.moving_time === 'number' &&
    typeof activity.distance === 'number'
  );
};

const fetchPage = (accessToken: string, after: number, page: number) =>
  fetch(`${apiUrl}/athlete/activities?after=${after}&per_page=${pageSize}&page=${page}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

/** Pulls every activity that started at or after `since`, page by page. */
export const fetchSince = async (since: Date): Promise<ExternalActivity[]> => {
  const after = Math.floor(since.getTime() / 1000);
  let token = await getToken();
  const activities: ExternalActivity[] = [];

  for (let page = 1; ; page += 1) {
    let response = await fetchPage(token.accessToken, after, page);
    if (response.status === 401) {
      // The token was revoked or rotated elsewhere before its expiry: refresh once and retry.
      token = await refresh(token);
      response = await fetchPage(token.accessToken, after, page);
    }
    if (!response.ok) throw new Error(`Strava activities request failed with ${response.status}`);
    const json: unknown = await response.json();
    if (!Array.isArray(json) || !json.every(isStravaActivity)) {
      throw new Error('Strava activities response has an unexpected shape');
    }
    logSync('strava', `page ${page}: ${json.length} activities`);
    activities.push(...json.map(normalizeStravaActivity));
    if (json.length < pageSize) return activities;
  }
};
