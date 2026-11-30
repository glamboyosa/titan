import { deleteItemAsync, getItemAsync, setItemAsync } from '@/integrations/secure-storage';

const keyName = 'openai.apiKey';

export const getOpenAIKey = () => getItemAsync(keyName);

export const saveOpenAIKey = (apiKey: string) => setItemAsync(keyName, apiKey);

export const hasOpenAIKey = async () => (await getOpenAIKey()) !== null;

export const removeOpenAIKey = () => deleteItemAsync(keyName);
