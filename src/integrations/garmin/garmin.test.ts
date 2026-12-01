import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { fetch as expoFetch } from 'expo/fetch';

import {
  connectGarmin,
  fetchSince,
  fetchSteps,
  findGarminTicket,
  garminKindFor,
  garminStatus,
  normalizeGarminActivity,
  uploadActivityFile,
} from '@/integrations/garmin';
import { deleteItemAsync, getItemAsync, setItemAsync } from '@/integrations/secure-storage';
import { fakeResponse, mockFetch, secondsFromNow } from '@/integrations/test-utils';
import { toLocalDateString } from '@/integrations/types';

jest.mock('@/integrations/sync-log', () => ({ logSync: jest.fn() }));

// What the fake cache folder holds, and the order file and network calls happen in.
const mockCacheFiles = new Map<string, Uint8Array>();
const mockCalls: string[] = [];

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));

jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    name: string;
    constructor(_folder: string, name: string) {
      this.name = name;
    }
    get exists() {
      return mockCacheFiles.has(this.name);
    }
    async write(bytes: Uint8Array) {
      await Promise.resolve();
      mockCacheFiles.set(this.name, bytes);
      mockCalls.push('write');
    }
    delete() {
      mockCacheFiles.delete(this.name);
      mockCalls.push('delete');
    }
  },
}));

jest.mock('@/integrations/secure-storage', () => {
  const memory = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => memory.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void memory.set(key, value),
    deleteItemAsync: async (key: string) => void memory.delete(key),
  };
});

/** An unsigned JWT with only an `exp` claim, base64url-encoded without padding like Garmin's. */
const jwt = (exp: number) =>
  `header.${btoa(JSON.stringify({ exp })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.signature`;

const tokenResponse = (refreshToken?: string) =>
  fakeResponse({ access_token: jwt(secondsFromNow(86400)), refresh_token: refreshToken, expires_in: 86400 });

const storedToken = async () => JSON.parse((await getItemAsync('garmin.login'))!);

const storeToken = async (expiresAt: number) => {
  await setItemAsync(
    'garmin.login',
    JSON.stringify({ accessToken: 'old', refreshToken: 'refresh-1', clientId: 'CLIENT_A', expiresAt }),
  );
  await deleteItemAsync('garmin.expired');
};

const activity = (activityId: number, typeKey = 'running') => ({
  activityId,
  startTimeLocal: '2026-11-27 07:30:00',
  activityType: { typeKey },
  duration: 1830.4,
  distance: 5200,
});

describe('findGarminTicket', () => {
  it('reads the ticket from a redirect URL', () => {
    expect(findGarminTicket({ url: 'https://sso.garmin.com/sso/embed?ticket=ST-0123-abcDEF-cas' })).toBe(
      'ST-0123-abcDEF-cas',
    );
  });

  it('reads the ticket from the success page script, with escaped slashes', () => {
    const html = '<script>var response_url = "https:\\/\\/sso.garmin.com\\/sso\\/embed?ticket=ST-9-xyz-cas";</script>';
    expect(findGarminTicket({ url: 'https://sso.garmin.com/sso/signin', html })).toBe('ST-9-xyz-cas');
  });

  it('finds nothing on the sign-in form', () => {
    expect(findGarminTicket({ url: 'https://sso.garmin.com/sso/signin?service=x', html: '<form></form>' })).toBeNull();
  });
});

describe('connectGarmin', () => {
  beforeEach(() => deleteItemAsync('garmin.login'));

  it('tries the next client ID when Garmin refuses one, then stores the tokens', async () => {
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(fakeResponse({}, { status: 400 }))
      .mockResolvedValueOnce(tokenResponse('refresh-1'));

    await connectGarmin('ST-1-abc-cas');

    const body = new URLSearchParams(String(fetchMock.mock.calls[1][1].body));
    expect(body.get('service_ticket')).toBe('ST-1-abc-cas');
    expect(body.get('service_url')).toBe('https://sso.garmin.com/sso/embed');
    expect(body.get('client_id')).toBe('GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(`Basic ${btoa('GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4:')}`);
    expect((await storedToken()).refreshToken).toBe('refresh-1');
    expect(await garminStatus()).toBe('connected');
  });

  it('tries the next client ID when one answers without a token', async () => {
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(fakeResponse({ error: 'unexpected' }))
      .mockResolvedValueOnce(tokenResponse('refresh-1'));

    await connectGarmin('ST-1-abc-cas');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await storedToken()).clientId).toBe('GARMIN_CONNECT_MOBILE_ANDROID_DI_2024Q4');
  });

  it('stores nothing when every client ID is refused', async () => {
    mockFetch().mockResolvedValue(fakeResponse({}, { status: 400 }));

    await expect(connectGarmin('ST-1-abc-cas')).rejects.toThrow('did not accept');
    expect(await garminStatus()).toBe('disconnected');
  });
});

describe('Garmin fetchSince', () => {
  it('refreshes a token close to expiry and keeps the old refresh token if none comes back', async () => {
    await storeToken(secondsFromNow(300));
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(fakeResponse([activity(1)]));

    await fetchSince(new Date(2026, 10, 1));

    const body = new URLSearchParams(String(fetchMock.mock.calls[0][1].body));
    expect(body.get('grant_type')).toBe('refresh_token');
    expect(body.get('refresh_token')).toBe('refresh-1');
    expect(body.get('client_id')).toBe('CLIENT_A');
    const stored = await storedToken();
    expect(stored.refreshToken).toBe('refresh-1');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(`Bearer ${stored.accessToken}`);
  });

  it('stores a rotated refresh token', async () => {
    await storeToken(secondsFromNow(300));
    mockFetch().mockResolvedValueOnce(tokenResponse('refresh-2')).mockResolvedValueOnce(fakeResponse([]));

    await fetchSince(new Date(2026, 10, 1));

    expect((await storedToken()).refreshToken).toBe('refresh-2');
  });

  it('refreshes and retries once when Garmin rejects a token early', async () => {
    await storeToken(secondsFromNow(86400));
    mockFetch()
      .mockResolvedValueOnce(fakeResponse({}, { status: 401 }))
      .mockResolvedValueOnce(tokenResponse('refresh-2'))
      .mockResolvedValueOnce(fakeResponse([activity(1)]));

    await expect(fetchSince(new Date(2026, 10, 1))).resolves.toHaveLength(1);
  });

  it('asks for a new sign-in when Garmin refuses the refresh token', async () => {
    await storeToken(secondsFromNow(300));
    mockFetch().mockResolvedValueOnce(fakeResponse({}, { status: 401 }));

    await expect(fetchSince(new Date(2026, 10, 1))).rejects.toThrow('sign in again');
    expect(await garminStatus()).toBe('expired');
  });

  it('pages by offset from the local start date until a page comes back short', async () => {
    await storeToken(secondsFromNow(86400));
    const fullPage = Array.from({ length: 100 }, (_, index) => activity(index));
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(fakeResponse(fullPage))
      .mockResolvedValueOnce(fakeResponse([activity(500)]));

    const activities = await fetchSince(new Date(2026, 10, 1, 23, 30));

    expect(activities).toHaveLength(101);
    expect(fetchMock.mock.calls[0][0]).toMatch(/startDate=2026-11-01&endDate=\d{4}-\d{2}-\d{2}&start=0&limit=100/);
    expect(fetchMock.mock.calls[1][0]).toContain('start=100');
  });
});

describe('Garmin fetchSince with odd entries', () => {
  it('skips an entry it cannot read and keeps the rest', async () => {
    await storeToken(secondsFromNow(86400));
    mockFetch().mockResolvedValueOnce(fakeResponse([activity(1), { activityId: 2, startTimeLocal: null }]));

    const activities = await fetchSince(new Date(2026, 10, 1));

    expect(activities.map((item) => item.externalId)).toEqual(['1']);
  });

  it('fails when no entry on a page can be read, rather than reporting an empty history', async () => {
    await storeToken(secondsFromNow(86400));
    mockFetch().mockResolvedValueOnce(fakeResponse([{ activityId: 2, startTimeLocal: null }]));

    await expect(fetchSince(new Date(2026, 10, 1))).rejects.toThrow('unexpected shape');
  });
});

describe('normalizeGarminActivity', () => {
  it.each([
    ['strength_training', 'strength'],
    ['running', 'run'],
    ['treadmill_running', 'run'],
    ['walking', 'walk'],
    ['indoor_cycling', 'ride'],
    ['yoga', 'other'],
  ])('maps %s to %s', (typeKey, kind) => {
    expect(garminKindFor(typeKey)).toBe(kind);
  });

  it('keeps the steps of a walk that reached Garmin from somewhere other than a Garmin device', () => {
    const walk = { ...activity(9, 'walking'), steps: 6000 };
    expect(normalizeGarminActivity({ ...walk, manufacturer: 'DEVELOPMENT' }).steps).toBe(6000);
    // The watch's walks are already in Garmin's day total, and an unknown maker is treated as the watch.
    expect(normalizeGarminActivity({ ...walk, manufacturer: 'GARMIN' }).steps).toBeUndefined();
    expect(normalizeGarminActivity(walk).steps).toBeUndefined();
    expect(normalizeGarminActivity({ ...activity(10), steps: 5000, manufacturer: 'DEVELOPMENT' }).steps).toBeUndefined();
  });

  it('leaves out duration and distance when Garmin sends null', () => {
    const normalized = normalizeGarminActivity({ ...activity(8, 'strength_training'), duration: null, distance: null });
    expect(normalized.durationMin).toBeUndefined();
    expect(normalized.distanceKm).toBeUndefined();
  });

  it('turns the local start time into ISO form and converts units', () => {
    expect(normalizeGarminActivity(activity(7))).toEqual({
      source: 'garmin',
      externalId: '7',
      startedAt: '2026-11-27T07:30:00',
      kind: 'run',
      durationMin: 31,
      distanceKm: 5.2,
    });
  });
});

describe('Garmin fetchSteps', () => {
  const today = toLocalDateString(new Date());

  it('takes today’s steps from the live daily summary, not the lagging history', async () => {
    await storeToken(secondsFromNow(86400));
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(fakeResponse([{ calendarDate: today, totalSteps: 76, stepGoal: 8000 }]))
      .mockResolvedValueOnce(fakeResponse({ displayName: 'test-runner' }))
      .mockResolvedValueOnce(fakeResponse({ totalSteps: 6412, dailyStepGoal: 8000 }));

    expect(await fetchSteps(new Date())).toEqual([{ date: today, steps: 6412, goal: 8000 }]);
    expect(fetchMock.mock.calls[2][0]).toContain(`/usersummary-service/usersummary/daily/test-runner?calendarDate=${today}`);
  });

  it('keeps the history’s figure when the live summary fails', async () => {
    await storeToken(secondsFromNow(86400));
    mockFetch()
      .mockResolvedValueOnce(fakeResponse([{ calendarDate: today, totalSteps: 76, stepGoal: 8000 }]))
      .mockResolvedValueOnce(fakeResponse({}, { status: 403 }));

    expect(await fetchSteps(new Date())).toEqual([{ date: today, steps: 76, goal: 8000 }]);
  });
});

/** Garmin's next answer to an upload. */
const answerUpload = (status: number, body: unknown = {}) =>
  jest.mocked(expoFetch).mockImplementationOnce(async () => {
    mockCalls.push(`upload ${status}`);
    return fakeResponse(body, { status }) as unknown as Awaited<ReturnType<typeof expoFetch>>;
  });

describe('uploadActivityFile', () => {
  beforeEach(() => {
    mockCacheFiles.clear();
    mockCalls.length = 0;
    jest.mocked(expoFetch).mockReset();
  });

  it('writes the file before uploading it and removes it after', async () => {
    await storeToken(secondsFromNow(86400));
    answerUpload(202, { detailedImportResult: { successes: [], failures: [] } });
    await uploadActivityFile(new Uint8Array([1, 2, 3]), 'titan-2026-12-01.fit');
    expect(mockCalls).toEqual(['write', 'upload 202', 'delete']);
    expect(mockCacheFiles.size).toBe(0);
  });

  it('counts a file Garmin already has as done', async () => {
    await storeToken(secondsFromNow(86400));
    answerUpload(409);
    await expect(uploadActivityFile(new Uint8Array([1]), 'titan-2026-12-01.fit')).resolves.toBeUndefined();
  });

  it('fails when Garmin reports the file as rejected', async () => {
    await storeToken(secondsFromNow(86400));
    answerUpload(202, { detailedImportResult: { failures: [{ messages: ['bad file'] }] } });
    await expect(uploadActivityFile(new Uint8Array([1]), 'titan-2026-12-01.fit')).rejects.toThrow('rejected');
    expect(mockCacheFiles.size).toBe(0);
  });
});
