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
import { PRAYER_ORDER, RawTimings } from '../services/prayer-api';
import type { PrayerSettings } from './prayer-storage';
import { nativeRemindersAvailable, syncSalahReminders } from './salah-reminders';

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

/**
 * Schedule the adhan reminders.
 *
 * Both platforms build the same list of upcoming prayer instants from a cached
 * month calendar (salah-reminders.ts). A fixed daily repeat would drift,
 * because prayer times move roughly a minute a day.
 *   - Android: the native scheduler arms one exact alarm at a time and chains.
 *   - iOS: dated local notifications for the next ~12 days (ios-reminders.ts).
 *
 * Safe to call repeatedly: both paths replace what they scheduled before.
 */
export async function schedulePrayerNotifications(
  _raw: RawTimings,
  settings: PrayerSettings,
): Promise<void> {
  if (nativeRemindersAvailable() || Platform.OS === 'ios') {
    // Android: notification permission is separate from exact-alarm
    // permission. Without it the chain still runs, the reminders just are not
    // displayed, so the user starts seeing them the moment they grant it.
    if (settings.notificationsEnabled) await requestNotificationPermission();
    await syncSalahReminders(settings).catch(() => {});
  }
}

/** Old builds scheduled fixed daily repeats under these ids; clear them. */
export async function cancelPrayerNotifications(): Promise<void> {
  for (const name of PRAYER_ORDER) {
    await Notifications.cancelScheduledNotificationAsync(`${NOTIF_PREFIX}${name}`).catch(() => {});
  }
}
