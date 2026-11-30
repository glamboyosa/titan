import { addDatabaseChangeListener, useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { rescheduleNotifications } from '@/notifications/device';
import { useNotificationSettings } from '@/notifications/settings';

// Tables whose rows change what the reminders say: the plan, away dates and runs.
const watched = new Set(['blocks', 'away', 'evidence']);
// A sync writes many rows in a burst; one replan after it settles is enough.
const settleMs = 1000;

/**
 * Keeps the morning reminders and run nudge in step with the plan. Replans when the app opens or
 * returns to the foreground, when the settings change, and after writes to the watched tables.
 * Needs the database opened with `enableChangeListener`.
 */
export const useNotificationScheduler = () => {
  const db = useSQLiteContext();
  const settings = useNotificationSettings();

  useEffect(() => {
    if (!settings || Platform.OS === 'web') return;
    const replan = () => rescheduleNotifications(db, settings);
    replan();

    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') replan();
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changes = addDatabaseChangeListener(({ tableName }) => {
      if (!watched.has(tableName)) return;
      clearTimeout(timer);
      timer = setTimeout(replan, settleMs);
    });
    return () => {
      appState.remove();
      changes.remove();
      clearTimeout(timer);
    };
  }, [db, settings]);
};
