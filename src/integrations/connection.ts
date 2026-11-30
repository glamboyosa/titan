import { deleteItemAsync, getItemAsync, setItemAsync } from '@/integrations/secure-storage';
import type { ActivitySource } from '@/integrations/types';

export type ConnectionStatus = 'connected' | 'expired' | 'disconnected';

/** The service refused the stored login: the user has to sign in on its web page again. */
export class SignInExpiredError extends Error {
  constructor(service: string) {
    super(`${service} needs you to sign in again`);
  }
}

/**
 * What one source keeps in SecureStore: its tokens or session details, plus a marker set when
 * the service stops accepting them. The marker keeps Settings showing "Sign in again" rather
 * than "Not connected", and keeps sync from retrying a login that can't work.
 */
export const connectionStore = <T>(source: ActivitySource) => {
  const key = `${source}.login`;
  const expiredKey = `${source}.expired`;

  const read = async (): Promise<T | null> => {
    const stored = await getItemAsync(key);
    return stored ? (JSON.parse(stored) as T) : null;
  };

  const status = async (): Promise<ConnectionStatus> => {
    if ((await read()) === null) return 'disconnected';
    return (await getItemAsync(expiredKey)) === null ? 'connected' : 'expired';
  };

  return {
    read,
    status,
    isConnected: async () => (await status()) === 'connected',
    write: async (value: T) => {
      await setItemAsync(key, JSON.stringify(value));
      await deleteItemAsync(expiredKey);
    },
    expire: () => setItemAsync(expiredKey, 'true'),
    clear: async () => {
      await deleteItemAsync(key);
      await deleteItemAsync(expiredKey);
    },
  };
};
