import { deleteItemAsync, getItemAsync, setItemAsync } from '@/integrations/secure-storage';
import { toLocalDateString, type ActivityKind, type ExternalActivity } from '@/integrations/types';

/**
 * Garmin Connect Personal API. There is no OAuth login for personal use: the user creates an API
 * key in Garmin Connect web and Titan exchanges it for a bearer token that lasts 24 hours. Paths
 * follow Garmin's official client, github.com/garmin/connect-personal-api-python.
 */
type GarminToken = { accessToken: string; expiresAt: number };

type GarminActivity = {
  activityId: number;
  startTimeLocal: string;
  activityType: { typeKey: string };
  duration?: number | null;
  distance?: number | null;
};

const apiKeyKey = 'garmin.apiKey';
const tokenKey = 'garmin.token';
const apiUrl = 'https://personal.connectapi.garmin.com';
const pageSize = 100;
// Garmin's own client reuses a cached token only while more than an hour remains.
const refreshMarginSec = 3600;

/** Reads the `exp` claim of the JWT the token endpoint returns. */
const readExpiry = (jwt: string) => {
  const payload = jwt.split('.')[1];
  if (!payload) throw new Error('Garmin token is not a JWT');
  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
  const json = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
  if (typeof json.exp !== 'number') throw new Error('Garmin token has no expiry');
  return json.exp as number;
};

const exchangeKey = async (apiKey: string): Promise<GarminToken> => {
  const response = await fetch(`${apiUrl}/personalapitoken-service/personal-api/personal-api-key/token`, {
    method: 'POST',
    headers: { Accept: '*/*', Authorization: `ApiKey ${apiKey}` },
  });
  if (!response.ok) throw new Error(`Garmin token request failed with ${response.status}`);
  // The body is the bare JWT, not a JSON object.
  const accessToken = (await response.text()).trim();
  const token = { accessToken, expiresAt: readExpiry(accessToken) };
  await setItemAsync(tokenKey, JSON.stringify(token));
  return token;
};

/** Checks the key by exchanging it once, then stores it. A rejected key is never saved. */
export const connectGarmin = async (apiKey: string) => {
  await exchangeKey(apiKey);
  await setItemAsync(apiKeyKey, apiKey);
};

export const isGarminConnected = async () => (await getItemAsync(apiKeyKey)) !== null;

export const disconnectGarmin = async () => {
  await deleteItemAsync(apiKeyKey);
  await deleteItemAsync(tokenKey);
};

const readApiKey = async () => {
  const apiKey = await getItemAsync(apiKeyKey);
  if (!apiKey) throw new Error('Garmin is not connected');
  return apiKey;
};

const getToken = async (): Promise<GarminToken> => {
  const stored = await getItemAsync(tokenKey);
  const token = stored ? (JSON.parse(stored) as GarminToken) : null;
  if (token && token.expiresAt > Math.floor(Date.now() / 1000) + refreshMarginSec) return token;
  return exchangeKey(await readApiKey());
};

export const garminKindFor = (typeKey: string): ActivityKind => {
  if (typeKey === 'strength_training') return 'strength';
  if (typeKey.includes('running') || typeKey === 'virtual_run') return 'run';
  if (typeKey === 'walking' || typeKey === 'hiking') return 'walk';
  if (typeKey.includes('cycling') || typeKey.includes('biking')) return 'ride';
  return 'other';
};

export const normalizeGarminActivity = (activity: GarminActivity): ExternalActivity => ({
  source: 'garmin',
  externalId: String(activity.activityId),
  startedAt: activity.startTimeLocal.replace(' ', 'T'),
  kind: garminKindFor(activity.activityType.typeKey),
  durationMin: typeof activity.duration === 'number' ? Math.round(activity.duration / 60) : undefined,
  distanceKm: typeof activity.distance === 'number' && activity.distance > 0 ? activity.distance / 1000 : undefined,
});

const isGarminActivity = (value: unknown): value is GarminActivity => {
  const activity = value as GarminActivity;
  return (
    typeof activity?.activityId === 'number' &&
    typeof activity.startTimeLocal === 'string' &&
    typeof activity.activityType?.typeKey === 'string'
  );
};

const fetchPage = (accessToken: string, startDate: string, start: number) =>
  fetch(
    `${apiUrl}/activitylist-service/activities/search/activities?startDate=${startDate}&start=${start}&limit=${pageSize}`,
    { headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` } },
  );

/** Pulls every activity from the local date of `since` onward. Garmin filters by whole days. */
export const fetchSince = async (since: Date): Promise<ExternalActivity[]> => {
  const startDate = toLocalDateString(since);
  let token = await getToken();
  const activities: ExternalActivity[] = [];

  for (let start = 0; ; start += pageSize) {
    let response = await fetchPage(token.accessToken, startDate, start);
    if (response.status === 401) {
      // Deleting the key in Garmin Connect kills its tokens early; a fresh exchange tells us if the key still works.
      token = await exchangeKey(await readApiKey());
      response = await fetchPage(token.accessToken, startDate, start);
    }
    if (!response.ok) throw new Error(`Garmin activities request failed with ${response.status}`);
    const json: unknown = await response.json();
    if (!Array.isArray(json) || !json.every(isGarminActivity)) {
      throw new Error('Garmin activities response has an unexpected shape');
    }
    activities.push(...json.map(normalizeGarminActivity));
    if (json.length < pageSize) return activities;
  }
};
