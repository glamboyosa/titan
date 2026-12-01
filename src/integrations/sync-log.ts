import type { ActivitySource } from '@/integrations/types';

/**
 * Logs sync progress to Metro in dev builds, so a sync on the phone can be followed from the Mac.
 * Messages carry counts, dates, paths and HTTP statuses only: never tokens, cookies or passwords.
 */
export const logSync = (source: ActivitySource | 'site', message: string) => {
  if (__DEV__) console.log(`[sync ${source}] ${message}`);
};
