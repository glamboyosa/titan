import { deleteItemAsync, getItemAsync, setItemAsync } from '@/integrations/secure-storage';
import { toLocalDateString, type ExternalActivity } from '@/integrations/types';

/**
 * GymMaster member portal, as mapped in docs/spikes/gymmaster.md. The portal keeps its session in
 * the `portalsession` cookie, which the native fetch cookie store holds between requests.
 */
export type GymMasterCredentials = { subdomain: string; email: string; password: string };

type Visit = { occurred_iso: string; status: string };

type VisitPage = { error: string | null; pagecount: number; visits: Visit[] };

const credentialsKey = 'gymmaster.credentials';

const portalUrl = (subdomain: string) => `https://${subdomain}.gymmasteronline.com/portal`;

const login = async ({ subdomain, email, password }: GymMasterCredentials) => {
  const response = await fetch(`${portalUrl(subdomain)}/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password }).toString(),
  });
  // A good login redirects to the account page; a bad one renders the login form again.
  if (!response.ok || !response.url.includes('/portal/account')) {
    throw new Error('GymMaster login failed');
  }
};

const readCredentials = async (): Promise<GymMasterCredentials> => {
  const stored = await getItemAsync(credentialsKey);
  if (!stored) throw new Error('GymMaster is not connected');
  return JSON.parse(stored) as GymMasterCredentials;
};

/** Logs in once to check the details, then stores them. Rejected details are never saved. */
export const connectGymMaster = async (credentials: GymMasterCredentials) => {
  // The subdomain becomes part of a URL host, so only a bare DNS label is accepted.
  if (!/^[a-z0-9-]+$/i.test(credentials.subdomain)) throw new Error('Gym subdomain is not valid');
  await login(credentials);
  await setItemAsync(credentialsKey, JSON.stringify(credentials));
};

export const isGymMasterConnected = async () => (await getItemAsync(credentialsKey)) !== null;

export const disconnectGymMaster = () => deleteItemAsync(credentialsKey);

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

const isJson = (response: Response) =>
  response.headers.get('content-type')?.includes('application/json') ?? false;

/** Pulls every granted visit from the local date of `since` onward, 20 per page. */
export const fetchSince = async (since: Date): Promise<ExternalActivity[]> => {
  const credentials = await readCredentials();
  const startDate = toLocalDateString(since);
  const pageUrl = (page: number) =>
    `${portalUrl(credentials.subdomain)}/account/visithistory/list?page=${page}&startdate=${startDate}&enddate=`;
  const activities: ExternalActivity[] = [];

  for (let page = 1, pageCount = 1; page <= pageCount; page += 1) {
    let response = await fetch(pageUrl(page), { credentials: 'include' });
    if (!isJson(response)) {
      // An expired session gets the login page as HTML instead of JSON.
      await login(credentials);
      response = await fetch(pageUrl(page), { credentials: 'include' });
    }
    if (!response.ok || !isJson(response)) {
      throw new Error(`GymMaster visit request failed with ${response.status}`);
    }
    const json: unknown = await response.json();
    if (!isVisitPage(json)) throw new Error('GymMaster visit response has an unexpected shape');
    if (json.error) throw new Error(`GymMaster visit request failed: ${json.error}`);
    pageCount = json.pagecount;
    activities.push(...json.visits.filter((visit) => visit.status === 'Granted').map(normalizeVisit));
  }
  return activities;
};
