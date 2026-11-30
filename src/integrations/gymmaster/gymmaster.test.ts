import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import {
  connectGymMaster,
  disconnectGymMaster,
  fetchSince,
  gymMasterSignInUrl,
  gymMasterStatus,
  isGymMasterConnected,
  isGymMasterSignedIn,
  readGymMasterForm,
} from '@/integrations/gymmaster';
import { setItemAsync } from '@/integrations/secure-storage';
import { fakeResponse, mockFetch } from '@/integrations/test-utils';

jest.mock('@/integrations/sync-log', () => ({ logSync: jest.fn() }));

jest.mock('@/integrations/secure-storage', () => {
  const memory = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => memory.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void memory.set(key, value),
    deleteItemAsync: async (key: string) => void memory.delete(key),
  };
});

const portal = 'https://testgym.gymmasteronline.com/portal';
const credentials = { subdomain: 'testgym', email: 'member@example.com', password: 'test-password' };
const accountPage = () => fakeResponse('<html>account</html>', { url: `${portal}/account/`, contentType: 'text/html' });
const loginPage = () => fakeResponse('<html>login</html>', { url: `${portal}/login`, contentType: 'text/html' });
const visitPage = (visits: object[], pagecount = 1) => fakeResponse({ error: null, pagecount, visits });

const visit = (occurredIso: string, status = 'Granted') => ({
  occurred: '27 Nov 2026 4:08 pm',
  occurred_iso: occurredIso,
  doorname: 'Front door',
  len: '',
  status,
  counted: true,
  pname: 'Test membership',
});

describe('GymMaster sign-in page', () => {
  it('rejects a subdomain that is not a bare host label', () => {
    expect(() => gymMasterSignInUrl('evil.example/x')).toThrow('subdomain');
    expect(gymMasterSignInUrl('testgym')).toBe(`${portal}/login`);
  });

  it('counts only the gym’s own account pages as signed in', () => {
    expect(isGymMasterSignedIn(`${portal}/account/`, 'testgym')).toBe(true);
    expect(isGymMasterSignedIn(`${portal}/login`, 'testgym')).toBe(false);
    expect(isGymMasterSignedIn('https://othergym.gymmasteronline.com/portal/account/', 'testgym')).toBe(false);
  });
});

describe('readGymMasterForm', () => {
  it('takes the email and password the portal form submits', () => {
    expect(readGymMasterForm({ email: 'member@example.com', password: 'test-password', facebook_userid: '' })).toEqual({
      email: 'member@example.com',
      password: 'test-password',
    });
    expect(readGymMasterForm({ q: 'search' })).toBeNull();
  });
});

describe('connectGymMaster', () => {
  it('rejects a subdomain that is not a bare host label', async () => {
    const fetchMock = mockFetch();

    await expect(connectGymMaster({ ...credentials, subdomain: 'evil.example/x' })).rejects.toThrow('subdomain');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not store details the portal turns down', async () => {
    mockFetch().mockResolvedValueOnce(loginPage());

    await expect(connectGymMaster(credentials)).rejects.toThrow('did not accept');
    expect(await gymMasterStatus()).toBe('disconnected');
  });

  it('posts the form fields and stores the login once the portal accepts it', async () => {
    const fetchMock = mockFetch().mockResolvedValueOnce(accountPage());

    await connectGymMaster(credentials);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${portal}/login`);
    expect(new URLSearchParams(init.body).get('email')).toBe('member@example.com');
    expect(await gymMasterStatus()).toBe('connected');
  });
});

describe('GymMaster fetchSince', () => {
  beforeEach(async () => {
    mockFetch().mockResolvedValueOnce(accountPage());
    await connectGymMaster(credentials);
  });

  it('reads every page the portal reports and keeps only granted visits', async () => {
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(
        visitPage([visit('2026-11-27T16:08:21.277674'), visit('2026-11-26T09:40:00.000000', 'Denied')], 2),
      )
      .mockResolvedValueOnce(visitPage([visit('2026-11-20T10:00:05.100000')], 2));

    const activities = await fetchSince(new Date(2026, 10, 1));

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${portal}/account/visithistory/list?page=1&startdate=2026-11-01&enddate=`,
      `${portal}/account/visithistory/list?page=2&startdate=2026-11-01&enddate=`,
    ]);
    expect(activities).toEqual([
      { source: 'gymmaster', externalId: '2026-11-27T16:08:21.277674', startedAt: '2026-11-27T16:08:21', kind: 'visit' },
      { source: 'gymmaster', externalId: '2026-11-20T10:00:05.100000', startedAt: '2026-11-20T10:00:05', kind: 'visit' },
    ]);
  });

  it('returns nothing for an empty history without asking for a page beyond it', async () => {
    const fetchMock = mockFetch().mockResolvedValueOnce(visitPage([], 0));

    await expect(fetchSince(new Date(2026, 10, 1))).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports a portal error instead of treating it as no visits', async () => {
    mockFetch().mockResolvedValueOnce(fakeResponse({ error: 'Something failed', pagecount: 0, visits: [] }));

    await expect(fetchSince(new Date(2026, 10, 1))).rejects.toThrow('Something failed');
  });

  it('signs in again silently and retries when the session has gone', async () => {
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(loginPage())
      .mockResolvedValueOnce(accountPage())
      .mockResolvedValueOnce(visitPage([visit('2026-11-27T16:08:21.277674')]));

    await expect(fetchSince(new Date(2026, 10, 1))).resolves.toHaveLength(1);
    expect(fetchMock.mock.calls[1][0]).toBe(`${portal}/login`);
    expect(await gymMasterStatus()).toBe('connected');
  });

  it('fails the sync but stays connected when the portal turns the saved login down', async () => {
    mockFetch().mockResolvedValueOnce(loginPage()).mockResolvedValueOnce(loginPage());

    await expect(fetchSince(new Date(2026, 10, 1))).rejects.toThrow('try again on the next sync');
    expect(await gymMasterStatus()).toBe('connected');

    // The next sync signs in again and gets the visits.
    mockFetch()
      .mockResolvedValueOnce(loginPage())
      .mockResolvedValueOnce(accountPage())
      .mockResolvedValueOnce(visitPage([visit('2026-11-27T16:08:21.277674')]));
    await expect(fetchSince(new Date(2026, 10, 1))).resolves.toHaveLength(1);
  });

  it('stays connected when an older build left a signed-out marker', async () => {
    await setItemAsync('gymmaster.expired', 'true');
    expect(await gymMasterStatus()).toBe('connected');
    expect(await isGymMasterConnected()).toBe(true);

    await disconnectGymMaster();
    expect(await isGymMasterConnected()).toBe(false);
  });

  it('stops when a fresh session still gets HTML back', async () => {
    mockFetch().mockResolvedValueOnce(loginPage()).mockResolvedValueOnce(accountPage()).mockResolvedValueOnce(loginPage());

    await expect(fetchSince(new Date(2026, 10, 1))).rejects.toThrow('login page again');
  });

  it('reads visits sent as JSON without a JSON content type', async () => {
    mockFetch().mockResolvedValueOnce(
      fakeResponse({ error: null, pagecount: 1, visits: [visit('2026-11-27T16:08:21.277674')] }, { contentType: 'text/html' }),
    );

    await expect(fetchSince(new Date(2026, 10, 1))).resolves.toHaveLength(1);
  });
});
