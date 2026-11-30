import { beforeAll, describe, expect, it, jest } from '@jest/globals';

import { connectGymMaster, fetchSince, isGymMasterConnected } from '@/integrations/gymmaster';
import { fakeResponse, mockFetch } from '@/integrations/test-utils';

jest.mock('@/integrations/secure-storage', () => {
  const memory = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => memory.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void memory.set(key, value),
    deleteItemAsync: async (key: string) => void memory.delete(key),
  };
});

const credentials = { subdomain: 'testgym', email: 'member@example.com', password: 'test-password' };
const portal = 'https://testgym.gymmasteronline.com/portal';
const loggedIn = () => fakeResponse('<html>account</html>', { url: `${portal}/account/`, contentType: 'text/html' });
const loginPage = () => fakeResponse('<html>login</html>', { url: `${portal}/login`, contentType: 'text/html' });

const visit = (occurredIso: string, status = 'Granted') => ({
  occurred: '27 Nov 2026 4:08 pm',
  occurred_iso: occurredIso,
  doorname: 'Front door',
  len: '',
  status,
  counted: true,
  pname: 'Test membership',
});

describe('connectGymMaster', () => {
  it('rejects a subdomain that is not a bare host label', async () => {
    const fetchMock = mockFetch();

    await expect(connectGymMaster({ ...credentials, subdomain: 'evil.example/x' })).rejects.toThrow('subdomain');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not store details when the portal shows the login form again', async () => {
    mockFetch().mockResolvedValueOnce(loginPage());

    await expect(connectGymMaster(credentials)).rejects.toThrow('login failed');
    expect(await isGymMasterConnected()).toBe(false);
  });

  it('posts the form fields and stores details after a good login', async () => {
    const fetchMock = mockFetch().mockResolvedValueOnce(loggedIn());

    await connectGymMaster(credentials);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${portal}/login`);
    expect(new URLSearchParams(init.body).get('email')).toBe('member@example.com');
    expect(await isGymMasterConnected()).toBe(true);
  });
});

describe('GymMaster fetchSince', () => {
  beforeAll(async () => {
    mockFetch().mockResolvedValueOnce(loggedIn());
    await connectGymMaster(credentials);
  });

  it('reads every page the portal reports and keeps only granted visits', async () => {
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(
        fakeResponse({ error: null, pagecount: 2, visits: [visit('2026-11-27T16:08:21.277674'), visit('2026-11-26T09:40:00.000000', 'Denied')] }),
      )
      .mockResolvedValueOnce(fakeResponse({ error: null, pagecount: 2, visits: [visit('2026-11-20T10:00:05.100000')] }));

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
    const fetchMock = mockFetch().mockResolvedValueOnce(fakeResponse({ error: null, pagecount: 0, visits: [] }));

    await expect(fetchSince(new Date(2026, 10, 1))).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports a portal error instead of treating it as no visits', async () => {
    mockFetch().mockResolvedValueOnce(fakeResponse({ error: 'Something failed', pagecount: 0, visits: [] }));

    await expect(fetchSince(new Date(2026, 10, 1))).rejects.toThrow('Something failed');
  });

  it('logs in again and retries when the session has expired', async () => {
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(loginPage())
      .mockResolvedValueOnce(loggedIn())
      .mockResolvedValueOnce(fakeResponse({ error: null, pagecount: 1, visits: [visit('2026-11-27T16:08:21.277674')] }));

    await expect(fetchSince(new Date(2026, 10, 1))).resolves.toHaveLength(1);
    expect(fetchMock.mock.calls[1][0]).toBe(`${portal}/login`);
  });

  it('stops when a fresh login still gets HTML back', async () => {
    mockFetch().mockResolvedValueOnce(loginPage()).mockResolvedValueOnce(loggedIn()).mockResolvedValueOnce(loginPage());

    await expect(fetchSince(new Date(2026, 10, 1))).rejects.toThrow('visit request failed');
  });
});
