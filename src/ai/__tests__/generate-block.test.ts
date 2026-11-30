import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { generateBlock } from '@/ai/generate-block';
import { removeOpenAIKey, saveOpenAIKey } from '@/ai/openai-key';
import { titanBuild } from '@/data/titan-build';
import { fakeResponse, mockFetch } from '@/integrations/test-utils';

jest.mock('@/integrations/secure-storage', () => {
  const memory = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => memory.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void memory.set(key, value),
    deleteItemAsync: async (key: string) => void memory.delete(key),
  };
});

const { id: _id, ...seed } = titanBuild;
const request = { request: 'Bigger arms, keep my runs', startDate: titanBuild.startDate, weeks: titanBuild.weeks };

/** A completed Responses API body whose message carries the given content part. */
const responseWith = (part: Record<string, unknown>, status = 'completed') => ({
  status,
  output: [
    { type: 'reasoning', summary: [] },
    { type: 'message', content: [part] },
  ],
});

const blockText = (block: unknown) => responseWith({ type: 'output_text', text: JSON.stringify(block) });

describe('generateBlock', () => {
  beforeEach(async () => {
    await saveOpenAIKey('sk-test-0123456789abcdef');
  });

  it('fails before calling OpenAI when no key is stored', async () => {
    await removeOpenAIKey();
    const fetchMock = mockFetch();

    await expect(generateBlock(request)).rejects.toThrow('No OpenAI key');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the request with a strict schema and returns the validated block', async () => {
    const fetchMock = mockFetch().mockResolvedValueOnce(fakeResponse(blockText(seed)));

    await expect(generateBlock(request)).resolves.toEqual(seed);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(init.headers.Authorization).toBe('Bearer sk-test-0123456789abcdef');
    const body = JSON.parse(init.body as string);
    expect(body.input).toContain('Bigger arms, keep my runs');
    expect(body.input).toContain('Start date: 2026-11-16');
    expect(body.input).toContain('Length: 8 weeks');
    expect(body.text.format).toMatchObject({ type: 'json_schema', strict: true });
  });

  it('reports a network failure', async () => {
    mockFetch().mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(generateBlock(request)).rejects.toThrow("Couldn't reach OpenAI");
  });

  it('reports an API error with its message', async () => {
    mockFetch().mockResolvedValueOnce(fakeResponse({ error: { message: 'Incorrect API key provided' } }, { status: 401 }));
    await expect(generateBlock(request)).rejects.toThrow('OpenAI returned 401: Incorrect API key provided');
  });

  it('reports a refusal', async () => {
    mockFetch().mockResolvedValueOnce(fakeResponse(responseWith({ type: 'refusal', refusal: 'Not able to help' })));
    await expect(generateBlock(request)).rejects.toThrow('OpenAI declined: Not able to help');
  });

  it('reports a response cut off before the block was finished', async () => {
    mockFetch().mockResolvedValueOnce(
      fakeResponse(responseWith({ type: 'output_text', text: '{"name":' }, 'incomplete')),
    );
    await expect(generateBlock(request)).rejects.toThrow('OpenAI stopped before finishing the block');
  });

  it('reports a block that fails validation', async () => {
    mockFetch().mockResolvedValueOnce(fakeResponse(blockText({ ...seed, startDate: '2026-11-17' })));
    await expect(generateBlock(request)).rejects.toThrow("OpenAI's block failed a check: startDate is not a Monday");
  });

  it('rejects a block for a different length than asked', async () => {
    mockFetch().mockResolvedValueOnce(fakeResponse(blockText(seed)));
    await expect(generateBlock({ ...request, weeks: 6 })).rejects.toThrow('instead of the dates asked for');
  });
});
