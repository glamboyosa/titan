import { connectionStore, type ConnectionStatus } from '@/integrations/connection';
import { logSync } from '@/integrations/sync-log';
import { toLocalDateString, type ExternalActivity } from '@/integrations/types';

/**
 * GymMaster member portal, as mapped in docs/spikes/gymmaster.md. The user signs in on the portal's
 * own page in the login sheet, which hands Titan the email and password they submitted. The portal
 * has no tokens, and its `portalsession` cookie lasts only until the app quits, so Titan keeps the
 * login in SecureStore and signs in again with fetch whenever the session has gone.
 */
export type GymMasterCredentials = { subdomain: string; email: string; password: string };

type Visit = { occurred_iso: string; status: string };

type VisitPage = { error: string | null; pagecount: number; visits: Visit[] };

const store = connectionStore<GymMasterCredentials>('gymmaster');

const portalUrl = (subdomain: string) => `https://${subdomain}.gymmasteronline.com/portal`;

// The subdomain becomes part of a URL host, so only a bare DNS label is accepted.
const checkSubdomain = (subdomain: string) => {
  if (!/^[a-z0-9-]+$/i.test(subdomain)) throw new Error('Gym subdomain is not valid');
};

export const gymMasterSignInUrl = (subdomain: string) => {
  checkSubdomain(subdomain);
  return `${portalUrl(subdomain)}/login`;
};

/** A good sign-in lands on the account pages; a bad one renders the login form again. */
export const isGymMasterSignedIn = (url: string, subdomain: string) =>
  url.startsWith(`${portalUrl(subdomain)}/account`);

/** The portal's own form fields, as the sign-in page submits them. */
export const readGymMasterForm = (form: Record<string, string>) =>
  form.email && form.password ? { email: form.email, password: form.password } : null;

/**
 * Signs in with fetch, which leaves the session cookie in the app's cookie store. Resolves false
 * when the portal turns the login down (it renders the form again instead of the account page).
 */
const login = async ({ subdomain, email, password }: GymMasterCredentials) => {
  const response = await fetch(`${portalUrl(subdomain)}/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password }).toString(),
  });
  if (!response.ok) throw new Error(`GymMaster login failed with ${response.status}`);
  return isGymMasterSignedIn(response.url, subdomain);
};

export const gymMasterSubdomain = async () => (await store.read())?.subdomain ?? null;

/**
 * Connected for as long as the login is stored. Titan holds the password, so a refused sign-in is
 * a failed sync to retry next time, never a reason to stop: the portal turns logins down now and
 * then, and the user asked never to have to sign in again. An expired marker an older build left
 * behind is ignored.
 */
export const gymMasterStatus = async (): Promise<ConnectionStatus> => ((await store.read()) ? 'connected' : 'disconnected');

export const isGymMasterConnected = async () => (await gymMasterStatus()) === 'connected';

export const disconnectGymMaster = store.clear;

export const normalizeVisit = (visit: Visit): ExternalActivity => ({
  source: 'gymmaster',
  externalId: visit.occurred_iso,
  // Gym-local time with microseconds; trimmed to seconds to match the other sources.
  startedAt: visit.occurred_iso.slice(0, 19),
  kind: 'visit',
});

const isVisitPage = (value: unknown): value is VisitPage => {
  const page = value as VisitPage;
  return (
    typeof page?.pagecount === 'number' &&
    Array.isArray(page.visits) &&
    page.visits.every((visit) => typeof visit?.occurred_iso === 'string' && typeof visit.status === 'string')
  );
};

/**
 * Reads a visit-list body as JSON, or undefined when it isn't: an expired session gets the login
 * page as HTML. Judged by the body, not the content-type header, which the portal may not set.
 */
const readJson = async (response: Response): Promise<unknown> => {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const visitPageUrl = (subdomain: string, startDate: string, page: number) =>
  `${portalUrl(subdomain)}/account/visithistory/list?page=${page}&startdate=${startDate}&enddate=`;

/** Signs in again; a refusal fails this sync only, and the next sync tries again. */
const renewSession = async (credentials: GymMasterCredentials) => {
  if (await login(credentials)) return;
  throw new Error('GymMaster turned down the saved login. Titan will try again on the next sync; if you changed your password, disconnect and connect again in Settings');
};

/** Reads one page of visits, signing in again once when the portal answers with its login page. */
const fetchVisitPage = async (credentials: GymMasterCredentials, startDate: string, page: number) => {
  const url = visitPageUrl(credentials.subdomain, startDate, page);
  let response = await fetch(url, { credentials: 'include' });
  let json = response.ok ? await readJson(response) : undefined;
  if (response.ok && json === undefined) {
    logSync('gymmaster', 'session gone, signing in again');
    await renewSession(credentials);
    response = await fetch(url, { credentials: 'include' });
    json = response.ok ? await readJson(response) : undefined;
  }
  if (!response.ok) throw new Error(`GymMaster visit request failed with ${response.status}`);
  if (json === undefined) throw new Error('GymMaster sent its login page again after signing in');
  if (!isVisitPage(json)) throw new Error('GymMaster visit response has an unexpected shape');
  if (json.error) throw new Error(`GymMaster visit request failed: ${json.error}`);
  return json;
};

/** Checks the login with the portal, then stores it. Rejected details are never saved. */
export const connectGymMaster = async (credentials: GymMasterCredentials) => {
  checkSubdomain(credentials.subdomain);
  if (!(await login(credentials))) throw new Error('GymMaster did not accept that email and password');
  await store.write(credentials);
};

/** Pulls every granted visit from the local date of `since` onward, 20 per page. */
export const fetchSince = async (since: Date): Promise<ExternalActivity[]> => {
  const credentials = await store.read();
  if (!credentials) throw new Error('GymMaster is not connected');
  const startDate = toLocalDateString(since);
  const activities: ExternalActivity[] = [];

  for (let page = 1, pageCount = 1; page <= pageCount; page += 1) {
    const json = await fetchVisitPage(credentials, startDate, page);
    pageCount = json.pagecount;
    logSync('gymmaster', `page ${page} of ${pageCount}: ${json.visits.length} visits`);
    activities.push(...json.visits.filter((visit) => visit.status === 'Granted').map(normalizeVisit));
  }
  return activities;
};

export type KioskCode = { door: string; token: string };

/**
 * Reads the QR on the gym's door screen: `gymmaster://checkin/<base64 of "door/<id>/token/<token>">`.
 * The screen shows a new token about every minute, so a code is only good right after it's scanned.
 */
export const parseKioskCode = (payload: string): KioskCode | null => {
  const match = /^gymmaster:\/\/checkin\/([A-Za-z0-9+/=]+)$/.exec(payload.trim());
  if (!match) return null;
  const parts = /^door\/(\d+)\/token\/(\w+)$/.exec(atob(match[1]));
  return parts ? { door: parts[1], token: parts[2] } : null;
};

/**
 * First try at checking in from Titan: signs in as the member, then sends the door and token to
 * GymMaster's member kiosk check-in. Returns GymMaster's reply as-is, so a test at the door shows
 * exactly what it accepts.
 */
export const tryKioskCheckIn = async ({ door, token }: KioskCode) => {
  const credentials = await store.read();
  if (!credentials) throw new Error('GymMaster is not connected');
  if (!(await login(credentials))) throw new Error('GymMaster did not accept the saved login');
  const response = await fetch(`${portalUrl(credentials.subdomain)}/api/v2/member/kiosk/checkin`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ doorid: door, door, token }).toString(),
  });
  const body = await response.text();
  logSync('gymmaster', `kiosk check-in ${response.status}: ${body.slice(0, 600)}`);
  return { status: response.status, body };
};

/**
 * GymMaster answers JSON; a non-2xx status or an error didn't check the member in. A reply saying
 * the member is already in (they scanned with the official app first) still means they're at the gym.
 */
export const kioskAccepted = (status: number, body: string) => {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return false;
  }
  if (typeof json !== 'object' || json === null) return false;
  const { error } = json as { error?: unknown };
  if (typeof error === 'string' && /already (checked|logged|signed) in/i.test(error)) return true;
  return status >= 200 && status < 300 && (error === undefined || error === null);
};
