import { beforeAll, describe, expect, it, jest } from '@jest/globals';

import { deleteItemAsync, getItemAsync, setItemAsync } from '@/integrations/secure-storage';
import { fetchSince, isStravaDetour, normalizeStravaActivity, parseStravaRedirect, stravaStatus } from '@/integrations/strava';
import { fakeResponse, mockFetch, secondsFromNow } from '@/integrations/test-utils';

jest.mock('@/integrations/sync-log', () => ({ logSync: jest.fn() }));

jest.mock('@/integrations/secure-storage', () => {
  const memory = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => memory.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void memory.set(key, value),
    deleteItemAsync: async (key: string) => void memory.delete(key),
  };
});

const activity = (id: number, sportType = 'Run') => ({
  id,
  sport_type: sportType,
  start_date_local: '2026-11-27T07:30:00Z',
  moving_time: 1800,
  distance: 5000,
});

const storeToken = async (expiresAt: number) => {
  await setItemAsync('strava.login', JSON.stringify({ accessToken: 'old', refreshToken: 'refresh-1', expiresAt }));
  await deleteItemAsync('strava.expired');
};

describe('Strava fetchSince', () => {
  beforeAll(() => {
    process.env.EXPO_PUBLIC_STRAVA_CLIENT_ID = 'test-client';
    process.env.EXPO_PUBLIC_STRAVA_CLIENT_SECRET = 'test-secret';
  });

  it('uses a stored token that is not close to expiry', async () => {
    await storeToken(secondsFromNow(6 * 3600));
    const fetchMock = mockFetch().mockResolvedValueOnce(fakeResponse([activity(1)]));

    const activities = await fetchSince(new Date('2026-11-01T00:00:00Z'));

    expect(activities).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer old');
  });

  it('refreshes a token within an hour of expiry and stores the rotated refresh token', async () => {
    await storeToken(secondsFromNow(600));
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(
        fakeResponse({ access_token: 'new', refresh_token: 'refresh-2', expires_at: secondsFromNow(21600) }),
      )
      .mockResolvedValueOnce(fakeResponse([]));

    await fetchSince(new Date('2026-11-01T00:00:00Z'));

    const refreshBody = new URLSearchParams(String(fetchMock.mock.calls[0][1].body));
    expect(refreshBody.get('grant_type')).toBe('refresh_token');
    expect(refreshBody.get('refresh_token')).toBe('refresh-1');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer new');
    expect(JSON.parse((await getItemAsync('strava.login'))!).refreshToken).toBe('refresh-2');
  });

  it('refreshes and retries once when Strava rejects a token early', async () => {
    await storeToken(secondsFromNow(6 * 3600));
    mockFetch()
      .mockResolvedValueOnce(fakeResponse({}, { status: 401 }))
      .mockResolvedValueOnce(
        fakeResponse({ access_token: 'new', refresh_token: 'refresh-2', expires_at: secondsFromNow(21600) }),
      )
      .mockResolvedValueOnce(fakeResponse([activity(1)]));

    await expect(fetchSince(new Date('2026-11-01T00:00:00Z'))).resolves.toHaveLength(1);
  });

  it('asks for a new sign-in when Strava refuses the refresh token', async () => {
    await storeToken(secondsFromNow(600));
    mockFetch().mockResolvedValueOnce(fakeResponse({ message: 'Bad Request' }, { status: 400 }));

    await expect(fetchSince(new Date('2026-11-01T00:00:00Z'))).rejects.toThrow('sign in again');
    expect(await stravaStatus()).toBe('expired');
  });

  it('keeps a stored token when a refresh fails for another reason', async () => {
    await storeToken(secondsFromNow(600));
    mockFetch().mockResolvedValueOnce(fakeResponse({}, { status: 503 }));

    await expect(fetchSince(new Date('2026-11-01T00:00:00Z'))).rejects.toThrow('503');
    expect(await stravaStatus()).toBe('connected');
  });

  it('keeps paging until a page comes back short', async () => {
    await storeToken(secondsFromNow(6 * 3600));
    const fullPage = Array.from({ length: 200 }, (_, index) => activity(index));
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(fakeResponse(fullPage))
      .mockResolvedValueOnce(fakeResponse([activity(500)]));

    const activities = await fetchSince(new Date('2026-11-01T00:00:00Z'));

    expect(activities).toHaveLength(201);
    expect(fetchMock.mock.calls[1][0]).toContain('page=2');
  });
});

describe('normalizeStravaActivity', () => {
  it.each([
    ['WeightTraining', 'strength'],
    ['Run', 'run'],
    ['TrailRun', 'run'],
    ['Walk', 'walk'],
    ['Ride', 'ride'],
    ['Yoga', 'other'],
  ])('maps %s to %s', (sportType, kind) => {
    expect(normalizeStravaActivity(activity(1, sportType)).kind).toBe(kind);
  });

  it('strips the false UTC marker and converts units', () => {
    expect(normalizeStravaActivity(activity(42))).toEqual({
      source: 'strava',
      externalId: '42',
      startedAt: '2026-11-27T07:30:00',
      kind: 'run',
      durationMin: 30,
      distanceKm: 5,
    });
  });
});

describe('parseStravaRedirect', () => {
  it('ignores pages that are not the redirect', () => {
    expect(parseStravaRedirect('https://www.strava.com/login')).toBeNull();
    expect(parseStravaRedirect('titan://localhost/stravax?code=abc')).toBeNull();
  });

  it('reads the code when the full scope was granted', () => {
    expect(parseStravaRedirect('titan://localhost/strava?state=&code=abc123&scope=read,activity:read_all')).toEqual({
      code: 'abc123',
    });
  });

  it('refuses a grant without private activities', () => {
    expect(parseStravaRedirect('titan://localhost/strava?state=&code=abc123&scope=read,activity:read')).toEqual({
      error: 'Strava needs access to all activities, including private ones',
    });
  });

  it('reports a declined consent', () => {
    expect(parseStravaRedirect('titan://localhost/strava?state=&error=access_denied')).toEqual({
      error: 'Strava access was declined',
    });
  });
});

describe('isStravaDetour', () => {
  it.each([
    'https://www.strava.com/login',
    'https://www.strava.com/session',
    'https://www.strava.com/oauth/authorize?client_id=1',
    'https://www.strava.com/o_auth/google?code=x',
    'https://accounts.google.com/o/oauth2/auth',
    'titan://localhost/strava?code=abc',
  ])('keeps %s, which is part of signing in', (url) => {
    expect(isStravaDetour(url)).toBe(false);
  });

  it.each(['https://www.strava.com/dashboard', 'https://www.strava.com/legal/privacy', 'https://strava.com/', 'https://www.strava.com'])(
    'treats %s as a detour',
    (url) => {
      expect(isStravaDetour(url)).toBe(true);
    },
  );

  it('ignores lookalike hosts', () => {
    expect(isStravaDetour('https://www.strava.com.evil.example/dashboard')).toBe(false);
  });
});
