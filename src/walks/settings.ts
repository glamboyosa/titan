import Storage from 'expo-sqlite/kv-store';
import { useEffect, useSyncExternalStore } from 'react';

import { parsePace, type WalkingPace } from '@/walks/estimate';

const key = 'walking-pace';

let current: WalkingPace | null = null;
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
      current = parsePace(raw);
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

/** The walking pace settings, or null until they are read from storage. */
export const useWalkingPace = () => {
  useEffect(() => {
    load();
  }, []);
  return useSyncExternalStore(subscribe, () => current);
};

export const saveWalkingPace = async (next: WalkingPace) => {
  await Storage.setItemAsync(key, JSON.stringify(next));
  current = next;
  emit();
};
