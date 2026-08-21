// ── Prayer settings + cache (AsyncStorage) ───────────────────────────
// Shared by the app UI, the notification scheduler, and the widget's
// headless task handler, so everything reads the same source of truth.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_MADHAB, DEFAULT_METHOD, PrayerName, RawTimings } from '../services/prayer-api';

const LOC_KEY = '@deenquest/prayer_location';
const SETTINGS_KEY = '@deenquest/prayer_settings';
const CACHE_KEY = '@deenquest/prayer_cache';
const CALENDAR_KEY = '@deenquest/prayer_calendar';

export interface PrayerLocation {
  latitude: number;
  longitude: number;
  label: string;
}

export interface PrayerSettings {
  method: number;
  madhab: number;
  /** Post a notification when each prayer's time arrives. */
  notificationsEnabled: boolean;
  mutedPrayers: PrayerName[];
  /**
   * Alarms the user set themselves, as minutes after that prayer's start.
   *
   * Stored as an offset rather than a clock time so the alarm follows the
   * prayer through the year instead of drifting out of its window — prayer
   * times move about a minute a day. A missing entry means no alarm.
   */
  alarms: Partial<Record<PrayerName, number>>;
}

export const DEFAULT_SETTINGS: PrayerSettings = {
  method: DEFAULT_METHOD,
  madhab: DEFAULT_MADHAB,
  notificationsEnabled: true,
  mutedPrayers: [],
  alarms: {},
};

export async function getPrayerLocation(): Promise<PrayerLocation | null> {
  try {
    const raw = await AsyncStorage.getItem(LOC_KEY);
    return raw ? (JSON.parse(raw) as PrayerLocation) : null;
  } catch {
    return null;
  }
}

export async function setPrayerLocation(loc: PrayerLocation): Promise<void> {
  await AsyncStorage.setItem(LOC_KEY, JSON.stringify(loc)).catch(() => {});
}

export async function getPrayerSettings(): Promise<PrayerSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<PrayerSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function setPrayerSettings(settings: PrayerSettings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)).catch(() => {});
}

export async function getCachedTimings(): Promise<RawTimings | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as RawTimings) : null;
  } catch {
    return null;
  }
}

export async function setCachedTimings(timings: RawTimings): Promise<void> {
  await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(timings)).catch(() => {});
}

// ── Multi-day calendar (backs the offline reminder schedule) ─────────
// Keyed by the settings that determine the numbers, so a change of location,
// method or madhab invalidates it rather than silently serving stale times.

export interface PrayerCalendar {
  /** Identifies what produced these timings; see calendarKey(). */
  key: string;
  days: RawTimings[];
}

export function calendarKey(
  loc: PrayerLocation,
  settings: Pick<PrayerSettings, 'method' | 'madhab'>,
): string {
  // Coordinates rounded to ~1km: finer than that never changes prayer times
  // meaningfully, and it stops GPS jitter from forcing constant refetches.
  const lat = loc.latitude.toFixed(2);
  const lon = loc.longitude.toFixed(2);
  return `${lat},${lon},${settings.method},${settings.madhab}`;
}

export async function getPrayerCalendar(): Promise<PrayerCalendar | null> {
  try {
    const raw = await AsyncStorage.getItem(CALENDAR_KEY);
    return raw ? (JSON.parse(raw) as PrayerCalendar) : null;
  } catch {
    return null;
  }
}

export async function setPrayerCalendar(calendar: PrayerCalendar): Promise<void> {
  await AsyncStorage.setItem(CALENDAR_KEY, JSON.stringify(calendar)).catch(() => {});
}
