import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { connectGarmin, fetchSince, garminKindFor, isGarminConnected, normalizeGarminActivity } from '@/integrations/garmin';
import { setItemAsync } from '@/integrations/secure-storage';
import { fakeResponse, mockFetch, secondsFromNow } from '@/integrations/test-utils';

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

const activity = (activityId: number, typeKey = 'running') => ({
  activityId,
  startTimeLocal: '2026-11-27 07:30:00',
  activityType: { typeKey },
  duration: 1830.4,
  distance: 5200,
});

describe('connectGarmin', () => {
  it('does not store a key that Garmin rejects', async () => {
    mockFetch().mockResolvedValueOnce(fakeResponse('', { status: 401 }));

    await expect(connectGarmin('bad-key')).rejects.toThrow('401');
    expect(await isGarminConnected()).toBe(false);
  });

  it('exchanges the key with the ApiKey header and stores it', async () => {
    const fetchMock = mockFetch().mockResolvedValueOnce(fakeResponse(`${jwt(secondsFromNow(86400))}\n`));

    await connectGarmin('personal-key');

    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('ApiKey personal-key');
    expect(await isGarminConnected()).toBe(true);
  });
});

describe('Garmin fetchSince', () => {
  beforeEach(() => setItemAsync('garmin.apiKey', 'personal-key'));

  it('exchanges the key again when the cached token is within an hour of expiry', async () => {
    const freshToken = jwt(secondsFromNow(86400));
    await setItemAsync('garmin.token', JSON.stringify({ accessToken: 'stale', expiresAt: secondsFromNow(600) }));
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(fakeResponse(freshToken))
      .mockResolvedValueOnce(fakeResponse([activity(1)]));

    await fetchSince(new Date(2026, 10, 1));

    expect(fetchMock.mock.calls[0][0]).toContain('/personal-api-key/token');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(`Bearer ${freshToken}`);
  });

  it('exchanges the key again and retries once when Garmin rejects a token early', async () => {
    await setItemAsync('garmin.token', JSON.stringify({ accessToken: 'revoked', expiresAt: secondsFromNow(86400) }));
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(fakeResponse('', { status: 401 }))
      .mockResolvedValueOnce(fakeResponse(jwt(secondsFromNow(86400))))
      .mockResolvedValueOnce(fakeResponse([activity(1)]));

    await expect(fetchSince(new Date(2026, 10, 1))).resolves.toHaveLength(1);
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('ApiKey personal-key');
  });

  it('pages by offset from the local start date until a page comes back short', async () => {
    await setItemAsync('garmin.token', JSON.stringify({ accessToken: 'valid', expiresAt: secondsFromNow(86400) }));
    const fullPage = Array.from({ length: 100 }, (_, index) => activity(index));
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(fakeResponse(fullPage))
      .mockResolvedValueOnce(fakeResponse([activity(500)]));

    const activities = await fetchSince(new Date(2026, 10, 1, 23, 30));

    expect(activities).toHaveLength(101);
    expect(fetchMock.mock.calls[0][0]).toContain('startDate=2026-11-01&start=0&limit=100');
    expect(fetchMock.mock.calls[1][0]).toContain('start=100');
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
