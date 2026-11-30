import Storage from 'expo-sqlite/kv-store';
import { useEffect, useSyncExternalStore } from 'react';

import { parseSettings, type NotificationSettings } from '@/notifications/plan';

const key = 'notification-settings';

// One copy for the whole app, so the rest timer reads its toggle synchronously as the app backgrounds.
let current: NotificationSettings | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const load = () => {
  loading ??= Storage.getItemAsync(key).then(
    (raw) => {
      current = parseSettings(raw);
      emit();
    },
    (error: unknown) => {
      // Cleared so the next screen to mount tries again instead of waiting on a failed read forever.
      loading = null;
      throw error;
    },
  );
  return loading;
};

/** The notification settings, or null until they are read from storage. */
export const useNotificationSettings = () => {
  useEffect(() => {
    load();
  }, []);
  return useSyncExternalStore(subscribe, () => current);
};

export const saveNotificationSettings = async (next: NotificationSettings) => {
  await Storage.setItemAsync(key, JSON.stringify(next));
  current = next;
  emit();
};
