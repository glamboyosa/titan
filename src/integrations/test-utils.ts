import { jest } from '@jest/globals';

type FakeResponse = {
  status: number;
  ok: boolean;
  url: string;
  headers: { get: (name: string) => string | null };
  json: () => Promise<unknown>;
  text: () => Promise<string>;
};

/** Builds the slice of a fetch Response the clients read. */
export const fakeResponse = (
  body: unknown,
  { status = 200, url = '', contentType = 'application/json' } = {},
): FakeResponse => ({
  status,
  ok: status >= 200 && status < 300,
  url,
  headers: { get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null) },
  json: async () => body,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

/** The request parts the tests inspect; the clients pass more than this. */
type FakeInit = { method: string; headers: Record<string, string>; body: string | URLSearchParams };

export const mockFetch = () => {
  const fetchMock = jest.fn<(url: string, init: FakeInit) => Promise<FakeResponse>>();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
};

/** Expiry a given number of seconds from now, in Unix seconds. */
export const secondsFromNow = (seconds: number) => Math.floor(Date.now() / 1000) + seconds;
