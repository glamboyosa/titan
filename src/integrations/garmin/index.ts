import { fetch as expoFetch } from 'expo/fetch';
import { File, Paths } from 'expo-file-system';

import type { DailySteps } from '@/data/types';
import { addDays } from '@/data/schedule';
import { connectionStore, SignInExpiredError } from '@/integrations/connection';
import { logSync } from '@/integrations/sync-log';
import { toLocalDateString, type ActivityKind, type ExternalActivity } from '@/integrations/types';

/**
 * Garmin Connect, signed in through Garmin's own SSO page in the login sheet. The page hands back
 * a one-time service ticket, which Titan trades for an OAuth2 token pair at Garmin's "DI" token
 * service, the way the Garmin Connect mobile app does. The exchange, client IDs and headers follow
 * python-garminconnect (github.com/cyberjunky/python-garminconnect, garminconnect/client), which
 * replaced garth after Garmin changed its login in March 2026.
 */
type GarminToken = { accessToken: string; refreshToken: string; clientId: string; expiresAt: number };

type GarminActivity = {
  activityId: number;
  startTimeLocal: string;
  activityType: { typeKey: string };
  duration?: number | null;
  distance?: number | null;
  steps?: number | null;
  /** `GARMIN` for a Garmin device; a file uploaded to Connect carries its own maker. */
  manufacturer?: string | null;
};

const store = connectionStore<GarminToken>('garmin');
const apiUrl = 'https://connectapi.garmin.com';
const tokenUrl = 'https://diauth.garmin.com/di-oauth2-service/oauth/token';
const ticketGrant = 'https://connectapi.garmin.com/di-oauth2-service/oauth/grant/service_ticket';
// Garmin rotates these per app release and retires old ones, so each is tried in turn.
const clientIds = [
  'GARMIN_CONNECT_MOBILE_ANDROID_DI_2025Q2',
  'GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4',
  'GARMIN_CONNECT_MOBILE_ANDROID_DI',
  'GARMIN_CONNECT_MOBILE_IOS_DI',
];
// Garmin's API tier expects the mobile app's identity on token and data requests.
const appHeaders = {
  'User-Agent': 'GCM-Android-5.23',
  'X-Garmin-User-Agent':
    'com.garmin.android.apps.connectmobile/5.23; ; Google/sdk_gphone64_arm64/google; Android/33; Dalvik/2.1.0',
  'X-Garmin-Paired-App-Version': '10861',
  'X-Garmin-Client-Platform': 'Android',
  'X-App-Ver': '10861',
  'X-Lang': 'en',
  'X-GCExperience': 'GC5',
};
const pageSize = 100;
const refreshMarginSec = 900;

// The embedded sign-in widget: it shows the ticket on its success page instead of redirecting
// into Garmin Connect, which would spend it.
const ssoEmbed = 'https://sso.garmin.com/sso/embed';
export const garminSignInUrl = `https://sso.garmin.com/sso/signin?${new URLSearchParams({
  id: 'gauth-widget',
  embedWidget: 'true',
  gauthHost: ssoEmbed,
  service: ssoEmbed,
  source: ssoEmbed,
  redirectAfterAccountLoginUrl: ssoEmbed,
  redirectAfterAccountCreationUrl: ssoEmbed,
}).toString()}`;

/**
 * Finds the service ticket on a page of the sign-in flow. The success page carries it in a script
 * URL, sometimes with escaped slashes, so the ticket ends at a quote, backslash, `&` or space.
 */
export const findGarminTicket = ({ url, html }: { url: string; html?: string }) => {
  const pattern = /[?&]ticket=(ST-[^"'&\\\s]+)/;
  return url.match(pattern)?.[1] ?? html?.match(pattern)?.[1] ?? null;
};

/** Reads the `exp` claim of a JWT. */
const readExpiry = (jwt: string) => {
  const payload = jwt.split('.')[1];
  if (!payload) throw new Error('Garmin token is not a JWT');
  const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
  const json = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')));
  if (typeof json.exp !== 'number') throw new Error('Garmin token has no expiry');
  return json.exp as number;
};

const postToken = (clientId: string, params: Record<string, string>) =>
  fetch(tokenUrl, {
    method: 'POST',
    headers: {
      ...appHeaders,
      Authorization: `Basic ${btoa(`${clientId}:`)}`,
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ client_id: clientId, ...params }).toString(),
  });

/** Reads a token response; null when it lacks a usable access or refresh token. */
const parseToken = async (response: Response, clientId: string, previous?: GarminToken): Promise<GarminToken | null> => {
  const json = await response.json().catch(() => null);
  if (typeof json?.access_token !== 'string') return null;
  // A refresh may or may not rotate the refresh token; keep the old one when it doesn't.
  const refreshToken = typeof json.refresh_token === 'string' ? json.refresh_token : previous?.refreshToken;
  if (!refreshToken) return null;
  return { accessToken: json.access_token, refreshToken, clientId, expiresAt: readExpiry(json.access_token) };
};

/** Trades the ticket from the sign-in page for tokens and stores them. A ticket works once. */
export const connectGarmin = async (ticket: string) => {
  for (const clientId of clientIds) {
    const response = await postToken(clientId, { service_ticket: ticket, grant_type: ticketGrant, service_url: ssoEmbed });
    if (response.status === 429) throw new Error('Garmin is rate limiting sign-ins. Try again later');
    // A refusal or a malformed answer for one client ID gets the next one, as python-garminconnect does.
    const token = response.ok ? await parseToken(response, clientId) : null;
    if (token) {
      await store.write(token);
      return;
    }
  }
  throw new Error('Garmin did not accept the sign-in');
};

const refresh = async (token: GarminToken) => {
  const response = await postToken(token.clientId, { grant_type: 'refresh_token', refresh_token: token.refreshToken });
  if (response.status === 400 || response.status === 401) {
    await store.expire();
    throw new SignInExpiredError('Garmin');
  }
  if (!response.ok) throw new Error(`Garmin token refresh failed with ${response.status}`);
  const refreshed = await parseToken(response, token.clientId, token);
  if (!refreshed) throw new Error('Garmin token response is missing fields');
  await store.write(refreshed);
  return refreshed;
};

const getToken = async () => {
  const token = await store.read();
  if (!token) throw new Error('Garmin is not connected');
  if (token.expiresAt > Math.floor(Date.now() / 1000) + refreshMarginSec) return token;
  return refresh(token);
};

export const garminStatus = store.status;

export const isGarminConnected = store.isConnected;

export const disconnectGarmin = store.clear;

export const garminKindFor = (typeKey: string): ActivityKind => {
  if (typeKey === 'strength_training') return 'strength';
  if (typeKey.includes('running') || typeKey === 'virtual_run') return 'run';
  if (typeKey === 'walking' || typeKey === 'hiking') return 'walk';
  if (typeKey.includes('cycling') || typeKey.includes('biking')) return 'ride';
  return 'other';
};

/**
 * Garmin's daily step total only counts what a Garmin device recorded. A walk that reached Connect
 * another way, such as an uploaded file, keeps its steps so Titan can add them to the day. Without
 * a maker or step count the walk is treated as the watch's, so nothing counts twice. This assumes
 * the watch wasn't worn on that walk: if it was, its steps are already in the day's total.
 */
const uploadedWalkSteps = (activity: GarminActivity) =>
  garminKindFor(activity.activityType.typeKey) === 'walk' &&
  typeof activity.steps === 'number' &&
  activity.steps > 0 &&
  typeof activity.manufacturer === 'string' &&
  activity.manufacturer.toUpperCase() !== 'GARMIN'
    ? activity.steps
    : undefined;

export const normalizeGarminActivity = (activity: GarminActivity): ExternalActivity => ({
  source: 'garmin',
  externalId: String(activity.activityId),
  startedAt: activity.startTimeLocal.replace(' ', 'T'),
  kind: garminKindFor(activity.activityType.typeKey),
  durationMin: typeof activity.duration === 'number' ? Math.round(activity.duration / 60) : undefined,
  distanceKm: typeof activity.distance === 'number' && activity.distance > 0 ? activity.distance / 1000 : undefined,
  steps: uploadedWalkSteps(activity),
});

const isGarminActivity = (value: unknown): value is GarminActivity => {
  const activity = value as GarminActivity;
  return (
    typeof activity?.activityId === 'number' &&
    typeof activity.startTimeLocal === 'string' &&
    typeof activity.activityType?.typeKey === 'string'
  );
};

/** GETs a Garmin Connect API path, refreshing once if the token was revoked before its expiry. */
const garminGet = async (path: string) => {
  const request = (token: GarminToken) =>
    fetch(`${apiUrl}${path}`, {
      headers: { ...appHeaders, Accept: 'application/json', Authorization: `Bearer ${token.accessToken}` },
    });
  const token = await getToken();
  const response = await request(token);
  if (response.status !== 401) return response;
  return request(await refresh(token));
};

/**
 * Uploads an activity file (FIT) to Garmin Connect, as its web uploader does, refreshing once if
 * the token was revoked before its expiry. Garmin answers before it has processed the file, so the
 * activity shows up in the activity list a few seconds later. A duplicate (409) counts as done.
 * React Native can't put raw bytes in a form, so the file goes through the cache folder.
 */
export const uploadActivityFile = async (bytes: Uint8Array, fileName: string) => {
  const file = new File(Paths.cache, fileName);
  try {
    await file.write(bytes);
    const request = (token: GarminToken) => {
      const form = new FormData();
      form.append('file', file);
      return expoFetch(`${apiUrl}/upload-service/upload`, {
        method: 'POST',
        headers: { ...appHeaders, Accept: 'application/json', Authorization: `Bearer ${token.accessToken}` },
        body: form,
      });
    };
    const token = await getToken();
    let response = await request(token);
    if (response.status === 401) response = await request(await refresh(token));
    if (response.status === 409) return;
    if (!response.ok) throw new Error(`Garmin upload failed with ${response.status}`);
    const json = (await response.json().catch(() => null)) as { detailedImportResult?: { failures?: unknown[] } } | null;
    if (json?.detailedImportResult?.failures?.length) throw new Error('Garmin rejected the uploaded session');
  } finally {
    if (file.exists) file.delete();
  }
};

/**
 * Body weight from the Garmin profile, in kg, or null when the profile has none. Garmin keeps it
 * in grams (python-garminconnect's get_userprofile_settings reads the same path).
 */
export const fetchWeightKg = async (): Promise<number | null> => {
  const response = await garminGet('/userprofile-service/userprofile/user-settings');
  if (!response.ok) throw new Error(`Garmin profile request failed with ${response.status}`);
  const json = (await response.json()) as { userData?: { weight?: unknown } };
  const grams = json.userData?.weight;
  return typeof grams === 'number' && grams > 0 ? grams / 1000 : null;
};

/** Pulls every activity from the local date of `since` onward. Garmin filters by whole days. */
export const fetchSince = async (since: Date): Promise<ExternalActivity[]> => {
  const startDate = toLocalDateString(since);
  // Garmin's own clients always send both ends of the range.
  const endDate = toLocalDateString(new Date());
  const activities: ExternalActivity[] = [];

  for (let start = 0; ; start += pageSize) {
    const response = await garminGet(
      `/activitylist-service/activities/search/activities?startDate=${startDate}&endDate=${endDate}&start=${start}&limit=${pageSize}`,
    );
    if (!response.ok) throw new Error(`Garmin activities request failed with ${response.status}`);
    const json: unknown = await response.json();
    if (!Array.isArray(json)) throw new Error('Garmin activities response has an unexpected shape');
    // One odd entry shouldn't stop the rest of the history, but a page with none readable means
    // the format changed, and a quiet empty sync would mark those days as done.
    const valid = json.filter(isGarminActivity);
    if (json.length > 0 && valid.length === 0) throw new Error('Garmin activities response has an unexpected shape');
    logSync('garmin', `offset ${start}: ${json.length} activities, ${json.length - valid.length} skipped`);
    activities.push(...valid.map(normalizeGarminActivity));
    if (json.length < pageSize) return activities;
  }
};

/**
 * The sets a watch recorded in one strength activity, as Garmin Connect's exercise-sets JSON
 * (python-garminconnect reads the same path).
 */
export const fetchExerciseSets = async (activityId: string): Promise<unknown> => {
  const response = await garminGet(`/activity-service/activity/${activityId}/exerciseSets`);
  if (!response.ok) throw new Error(`Garmin exercise sets request failed with ${response.status}`);
  return response.json();
};

type GarminDaySteps = { calendarDate: string; totalSteps: number | null; stepGoal?: number | null };

const isGarminDaySteps = (value: unknown): value is GarminDaySteps => {
  const day = value as GarminDaySteps;
  return typeof day?.calendarDate === 'string' && (day.totalSteps === null || typeof day.totalSteps === 'number');
};

// Garmin's daily steps endpoint answers at most 28 days per request.
const stepsPageDays = 28;

/**
 * Daily step totals from the local date of `since` through today, from Garmin Connect's daily
 * summary (the path garth's DailySteps reads). Days the watch recorded nothing are left out.
 */
export const fetchSteps = async (since: Date): Promise<DailySteps[]> => {
  const today = toLocalDateString(new Date());
  const days: DailySteps[] = [];
  for (let start = toLocalDateString(since); start <= today; start = addDays(start, stepsPageDays)) {
    const lastDay = addDays(start, stepsPageDays - 1);
    const end = lastDay < today ? lastDay : today;
    const response = await garminGet(`/usersummary-service/stats/steps/daily/${start}/${end}`);
    if (!response.ok) throw new Error(`Garmin steps request failed with ${response.status}`);
    const json: unknown = await response.json();
    if (!Array.isArray(json) || !json.every(isGarminDaySteps)) throw new Error('Garmin steps response has an unexpected shape');
    for (const day of json) {
      if (day.totalSteps === null) continue;
      days.push({ date: day.calendarDate, steps: day.totalSteps, goal: day.stepGoal ?? null });
    }
  }
  const live = await fetchTodaySteps(today);
  const stored = days.find((day) => day.date === today);
  logSync('garmin', `fetched ${days.length} days of steps; today ${stored?.steps ?? 'none'} in history, ${live?.steps ?? 'none'} live`);
  if (!live) return days;
  return [...days.filter((day) => day.date !== today), { ...live, goal: live.goal ?? stored?.goal ?? null }];
};

type GarminDaySummary = { totalSteps?: number | null; dailyStepGoal?: number | null };

/**
 * Today's running total from the daily summary the Connect app shows. The daily steps history
 * only settles after the day ends, so its figure for today can lag far behind. The summary path
 * needs the account's display name (python-garminconnect's get_user_summary does the same). A
 * failure here keeps the history's figure rather than failing the steps sync.
 */
const fetchTodaySteps = async (today: string): Promise<DailySteps | null> => {
  try {
    const profile = await garminGet('/userprofile-service/socialProfile');
    if (!profile.ok) throw new Error(`profile request failed with ${profile.status}`);
    const { displayName } = (await profile.json()) as { displayName?: unknown };
    if (typeof displayName !== 'string') throw new Error('profile has no display name');
    const response = await garminGet(
      `/usersummary-service/usersummary/daily/${encodeURIComponent(displayName)}?calendarDate=${today}`,
    );
    if (!response.ok) throw new Error(`summary request failed with ${response.status}`);
    const summary = (await response.json()) as GarminDaySummary;
    if (typeof summary.totalSteps !== 'number') return null;
    return { date: today, steps: summary.totalSteps, goal: typeof summary.dailyStepGoal === 'number' ? summary.dailyStepGoal : null };
  } catch (error) {
    logSync('garmin', `live steps failed: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
};
