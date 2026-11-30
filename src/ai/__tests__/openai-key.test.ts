import { describe, expect, it, jest } from '@jest/globals';

import { openAIKeyEnding, removeOpenAIKey, saveOpenAIKey } from '@/ai/openai-key';

jest.mock('@/integrations/secure-storage', () => {
  const memory = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => memory.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void memory.set(key, value),
    deleteItemAsync: async (key: string) => void memory.delete(key),
  };
});

describe('the saved OpenAI key', () => {
  it('shows only its last four characters, and nothing once removed', async () => {
    await saveOpenAIKey('sk-test-0123456789ab12');
    expect(await openAIKeyEnding()).toBe('ab12');

    await removeOpenAIKey();
    expect(await openAIKeyEnding()).toBeNull();
  });

  it('refuses a paste too short to be a key, which its ending would show in full', async () => {
    await expect(saveOpenAIKey('abc')).rejects.toThrow('too short');
    expect(await openAIKeyEnding()).toBeNull();
  });
});
