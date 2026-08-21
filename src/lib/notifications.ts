// ── Adhan (prayer) local notifications ───────────────────────────────
// Entry point for the adhan reminders. On Android the actual scheduling lives
// in lib/salah-reminders.ts (native AlarmManager, one alarm at a time); this
// file keeps the permission/channel handling and the iOS fallback path.
//
// Two different things fire from that scheduler: a silent reminder when a
// prayer's time arrives, and a real ringing alarm at any time inside the window
// that the user set for themselves.
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { PRAYER_ORDER, RawTimings, to12h } from '../services/prayer-api';
import type { PrayerSettings } from './prayer-storage';
import { ADHAN_BODY, nativeRemindersAvailable, syncSalahReminders } from './salah-reminders';

// On Android the reminder channels are created natively (SalahRingService and
// SalahNotifier), because they carry the device's own ALARM ringtone — a URI
// the JS channel API cannot express. JS only handles the permission here.
//
// Channels from earlier versions, deleted on the next permission check so the
// user is not left with dead entries in Android's notification settings.
const LEGACY_ALARM_CHANNELS = [
  'prayer-times',
  'prayer-times-v2',
  'prayer-times-v3',
  'prayer-alarms',
  'prayer-alarms-v2',
  'salah-alarm-native',
  'salah-alarm-native-v2',
  'salah-alarm-fallback',
];
const NOTIF_PREFIX = 'deenquest-prayer-';

// Controls how a notification shows while the app is foregrounded.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    for (const old of LEGACY_ALARM_CHANNELS) {
      await Notifications.deleteNotificationChannelAsync(old).catch(() => {});
    }
  }
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

function parseHM(hhmm: string): { h: number; m: number } | null {
  const match = /(\d{1,2}):(\d{2})/.exec(hhmm ?? '');
  if (!match) return null;
  return { h: parseInt(match[1], 10), m: parseInt(match[2], 10) };
}

/**
 * Schedule the adhan reminders.
 *
 * On Android this delegates to the native dynamic scheduler: one exact alarm
 * for the next prayer, re-armed each time it fires. A fixed daily repeat would
 * drift, because prayer times move roughly a minute a day.
 *
 * iOS has no AlarmManager equivalent, so it keeps the daily repeating trigger;
 * the drift is corrected every time the app refreshes its timings.
 *
 * Safe to call repeatedly — both paths cancel before they schedule.
 */
export async function schedulePrayerNotifications(
  raw: RawTimings,
  settings: PrayerSettings,
): Promise<void> {
  await cancelPrayerNotifications();

  if (nativeRemindersAvailable()) {
    // Notification permission is separate from exact-alarm permission: without
    // it the chain still runs, the reminders just are not displayed, so the
    // user starts seeing them the moment they grant it.
    if (settings.notificationsEnabled) await requestNotificationPermission();
    await syncSalahReminders(settings).catch(() => {});
    return;
  }

  if (!settings.notificationsEnabled) return;
  const granted = await requestNotificationPermission();
  if (!granted) return;

  for (const name of PRAYER_ORDER) {
    if (settings.mutedPrayers.includes(name)) continue;
    const hm = parseHM(raw.timings[name]);
    if (!hm) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: `${NOTIF_PREFIX}${name}`,
      content: {
        title: `${name} — ${to12h(raw.timings[name])}`,
        body: ADHAN_BODY[name],
        sound: true,
        data: { screen: 'Salah' },
        // No channelId: this branch is reached only when the native scheduler
        // is unavailable, which in practice means iOS. Android always goes
        // through SalahRingService, which owns its own channels.
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: hm.h,
        minute: hm.m,
      },
    }).catch(() => {});
  }
}

export async function cancelPrayerNotifications(): Promise<void> {
  for (const name of PRAYER_ORDER) {
    await Notifications.cancelScheduledNotificationAsync(`${NOTIF_PREFIX}${name}`).catch(() => {});
  }
}
