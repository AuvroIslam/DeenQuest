// ── Adhan (prayer) local notifications ───────────────────────────────
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { PRAYER_ORDER, PrayerName, RawTimings, to12h } from '../services/prayer-api';
import type { PrayerSettings } from './prayer-storage';

const CHANNEL_ID = 'prayer-times';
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
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Prayer Times',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#7C3AED',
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
