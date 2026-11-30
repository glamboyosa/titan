import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  dismissNotificationAsync,
  getAllScheduledNotificationsAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  type NotificationContentInput,
  type NotificationPermissionsStatus,
} from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { listAway, listBlocks, listRuns } from '@/data/db';
import { startOfWeek } from '@/data/schedule';
import { isPlannedId, nextRunNudgeDate, planNotifications, type NotificationSettings, type PlannedNotification } from '@/notifications/plan';

// Scheduling has no web implementation; Expo web is only used for layout checks.
const canSchedule = Platform.OS !== 'web';

// Android files each kind under its own channel, so the run nudge can stay silent.
const channels = {
  morning: { name: 'Morning reminder', importance: AndroidImportance.DEFAULT },
  runs: { name: 'Run nudge', importance: AndroidImportance.LOW },
  rest: { name: 'Rest timer', importance: AndroidImportance.HIGH },
};

// Android shows no permission prompt until a channel exists. Elsewhere this does nothing.
const ensureChannels = () =>
  Promise.all(Object.entries(channels).map(([id, channel]) => setNotificationChannelAsync(id, channel)));

/** `ask` while the system will still show its prompt; `denied` once only system settings can turn it on. */
export type Permission = 'granted' | 'ask' | 'denied';

const toPermission = ({ granted, canAskAgain }: NotificationPermissionsStatus): Permission =>
  granted ? 'granted' : canAskAgain ? 'ask' : 'denied';

export const notificationPermission = async () => toPermission(await getPermissionsAsync());

export const requestNotificationPermission = async () => {
  await ensureChannels();
  return toPermission(await requestPermissionsAsync());
};

const content = (kind: PlannedNotification['kind'], title: string): NotificationContentInput =>
  kind === 'runs' ? { title, sound: false, interruptionLevel: 'passive' } : { title, sound: true };

const replan = async (db: SQLiteDatabase, settings: NotificationSettings) => {
  const scheduled = await getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((entry) => isPlannedId(entry.identifier))
      .map((entry) => cancelScheduledNotificationAsync(entry.identifier)),
  );
  if ((!settings.morning && !settings.runNudge) || (await notificationPermission()) !== 'granted') return;

  await ensureChannels();
  const now = new Date();
  const nudgeDate = nextRunNudgeDate(now);
  const [blocks, away, weekRuns] = await Promise.all([
    listBlocks(db),
    listAway(db),
    listRuns(db, startOfWeek(nudgeDate), nudgeDate),
  ]);
  for (const planned of planNotifications({ blocks, away, now, settings, weekRuns })) {
    await scheduleNotificationAsync({
      identifier: planned.id,
      content: content(planned.kind, planned.title),
      trigger: { type: SchedulableTriggerInputTypes.DATE, date: planned.fireAt, channelId: planned.kind },
    });
  }
};

// One replan at a time: a settings change and a database change landing together must not
// interleave their cancels and schedules into duplicates.
let queue = Promise.resolve();

/** Cancels the planned reminders and schedules them again from the database and `settings`. */
export const rescheduleNotifications = (db: SQLiteDatabase, settings: NotificationSettings) => {
  if (!canSchedule) return Promise.resolve();
  queue = queue.catch(() => undefined).then(() => replan(db, settings));
  return queue;
};

const restId = 'rest';

/** Alerts at `endsAt` that the rest is over. Scheduling again replaces it. */
export const scheduleRestEnd = async (endsAt: number) => {
  if (!canSchedule) return;
  // Permission may have been granted in system settings, which never created the channels.
  await ensureChannels();
  await scheduleNotificationAsync({
    identifier: restId,
    content: { title: 'Rest over', sound: true },
    trigger: { type: SchedulableTriggerInputTypes.DATE, date: endsAt, channelId: 'rest' },
  });
};

/** Cancels the rest alert, and clears it from the notification list if it already fired. */
export const cancelRestEnd = async () => {
  if (!canSchedule) return;
  await Promise.all([cancelScheduledNotificationAsync(restId), dismissNotificationAsync(restId)]);
};
