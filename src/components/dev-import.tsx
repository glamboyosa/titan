import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { importBackup, parseBackup } from '@/data/backup';

declare global {
  interface Window {
    titanImport?: (text: string) => Promise<void>;
  }
}

/**
 * Development web builds only: exposes `window.titanImport(json)` so a recording script can load
 * an exported history into a throwaway browser database. Never present in a phone build.
 */
export const DevImport = () => {
  const db = useSQLiteContext();
  useEffect(() => {
    if (!__DEV__ || Platform.OS !== 'web') return;
    window.titanImport = (text) => importBackup(db, parseBackup(text));
    return () => {
      delete window.titanImport;
    };
  }, [db]);
  return null;
};
