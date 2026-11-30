import { deleteItemAsync, getItemAsync, setItemAsync } from '@/integrations/secure-storage';

const keyName = 'openai.apiKey';

export const getOpenAIKey = () => getItemAsync(keyName);

// OpenAI keys run to dozens of characters; anything this short is a mis-paste, and its last four
// characters would be the whole thing.
const shortestKey = 20;

export const saveOpenAIKey = async (apiKey: string) => {
  if (apiKey.length < shortestKey) throw new Error("That's too short to be an OpenAI key");
  await setItemAsync(keyName, apiKey);
};

export const hasOpenAIKey = async () => (await getOpenAIKey()) !== null;

/** The last four characters of the saved key, enough to tell keys apart, or null when none is saved. */
export const openAIKeyEnding = async () => (await getOpenAIKey())?.slice(-4) ?? null;

export const removeOpenAIKey = () => deleteItemAsync(keyName);
