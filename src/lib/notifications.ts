// ── Adhan (prayer) local notifications ───────────────────────────────
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { buildPrayerWindows, PRAYER_ORDER, PrayerName, RawTimings, to12h } from '../services/prayer-api';
import type { AlarmRule, PrayerSettings } from './prayer-storage';

const CHANNEL_ID = 'prayer-times';
// Android channels are immutable once created — sound/importance changes are
// ignored on an existing channel. Bump this suffix whenever the definition
// below changes, and delete the superseded id so it doesn't linger in settings.
const ALARM_CHANNEL_ID = 'prayer-alarms-v2';
const LEGACY_ALARM_CHANNELS = ['prayer-alarms'];
const NOTIF_PREFIX = 'deenquest-prayer-';
const ALARM_PREFIX = 'deenquest-alarm-';
const ALARM_SOUND = 'salah_alarm.wav';
const ALARM_CATEGORY = 'salah-alarm';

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
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Prayer Times',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#7C3AED',
    });
    for (const old of LEGACY_ALARM_CHANNELS) {
      await Notifications.deleteNotificationChannelAsync(old).catch(() => {});
    }
    // Separate, louder channel so alarms can be tuned (or silenced) on their
    // own without touching the adhan notifications.
    await Notifications.setNotificationChannelAsync(ALARM_CHANNEL_ID, {
      name: 'Salah Alarms',
      importance: Notifications.AndroidImportance.MAX,
      // A 20s bell rather than the default blip — a notification tone is too
      // easy to miss when it's standing in for an alarm.
      sound: ALARM_SOUND,
      vibrationPattern: [0, 500, 250, 500, 250, 500, 250, 500],
      lightColor: '#7C3AED',
      enableVibrate: true,
    });
  }
  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === 'granted') return true;
  const { status } = await Notifications.requestPermissionsAsync();
  return status === 'granted';
}

const ADHAN_BODY: Record<PrayerName, string> = {
  Fajr: 'Dawn prayer — the best of deeds. حي على الصلاة',
  Dhuhr: 'Midday prayer. Take a moment to stand before Allah.',
  Asr: 'Afternoon prayer. Guard your prayers, especially the middle one.',
  Maghrib: 'Sunset prayer. A blessed time for duʿa.',
  Isha: 'Night prayer. End your day with your Lord.',
};

function parseHM(hhmm: string): { h: number; m: number } | null {
  const match = /(\d{1,2}):(\d{2})/.exec(hhmm ?? '');
  if (!match) return null;
  return { h: parseInt(match[1], 10), m: parseInt(match[2], 10) };
}

/**
 * Schedule a daily repeating notification at each (non-muted) prayer time.
 * Times drift ~1 min/day, so this is re-run whenever timings refresh. Safe to
 * call repeatedly — it cancels the previous set first.
 */
export async function schedulePrayerNotifications(
  raw: RawTimings,
  settings: PrayerSettings,
): Promise<void> {
  await cancelPrayerNotifications();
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
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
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


// ── Salah alarms ─────────────────────────────────────────────────────

/** Resolve a rule against a day's window into an actual Date. */
export function alarmTimeFor(rule: AlarmRule, start: Date, end: Date): Date {
  switch (rule) {
    case 'start+15': return new Date(start.getTime() + 15 * 60000);
    case 'end-30': return new Date(end.getTime() - 30 * 60000);
    case 'end-15': return new Date(end.getTime() - 15 * 60000);
  }
}

const ALARM_BODY: Record<AlarmRule, string> = {
  'start+15': 'The window is open — time to pray.',
  'end-30': 'About 30 minutes left in the window.',
  'end-15': 'Only 15 minutes left — pray before the window closes.',
};

/**
 * Schedule the user's chosen alarms. Times are recomputed from the current
 * window every time timings refresh, so an alarm defined as "15 min before
 * Fajr ends" follows the prayer as it drifts rather than sticking to a fixed
 * clock time. Safe to call repeatedly — it cancels the previous set first.
 */
export async function scheduleSalahAlarms(
  raw: RawTimings,
  settings: PrayerSettings,
): Promise<void> {
  await cancelSalahAlarms();
  const rules = settings.alarms ?? {};
  if (Object.keys(rules).length === 0) return;
  const granted = await requestNotificationPermission();
  if (!granted) return;
  await registerAlarmCategory();

  const windows = buildPrayerWindows(raw);
  for (const w of windows) {
    const rule = rules[w.name];
    if (!rule) continue;
    const at = alarmTimeFor(rule, w.start, w.end);
    // A rule can fall outside a very short window; skip rather than fire early.
    if (at <= w.start || at >= w.end) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: `${ALARM_PREFIX}${w.name}`,
      content: {
        title: `${w.name} alarm — ${to12h(`${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`)}`,
        body: ALARM_BODY[rule],
        sound: ALARM_SOUND,
        data: { screen: 'Salah' },
        categoryIdentifier: ALARM_CATEGORY,
        ...(Platform.OS === 'android'
          ? { channelId: ALARM_CHANNEL_ID, priority: Notifications.AndroidNotificationPriority.MAX }
          : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: at.getHours(),
        minute: at.getMinutes(),
      },
    }).catch(() => {});
  }
}

/**
 * Register the Dismiss action shown on alarm notifications. Safe to call more
 * than once — re-registering the same category is a no-op.
 */
export async function registerAlarmCategory(): Promise<void> {
  await Notifications.setNotificationCategoryAsync(ALARM_CATEGORY, [
    { identifier: 'dismiss', buttonTitle: 'Dismiss', options: { opensAppToForeground: false } },
  ]).catch(() => {});
}

export async function cancelSalahAlarms(): Promise<void> {
  for (const name of PRAYER_ORDER) {
    await Notifications.cancelScheduledNotificationAsync(`${ALARM_PREFIX}${name}`).catch(() => {});
  }
}
