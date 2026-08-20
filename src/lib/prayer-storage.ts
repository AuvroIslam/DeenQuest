// ── Prayer settings + cache (AsyncStorage) ───────────────────────────
// Shared by the app UI, the notification scheduler, and the widget's
// headless task handler, so everything reads the same source of truth.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_MADHAB, DEFAULT_METHOD, PrayerName, RawTimings } from '../services/prayer-api';

const LOC_KEY = '@deenquest/prayer_location';
const SETTINGS_KEY = '@deenquest/prayer_settings';
const CACHE_KEY = '@deenquest/prayer_cache';

export interface PrayerLocation {
  latitude: number;
  longitude: number;
  label: string;
}

/**
 * When an alarm fires, expressed relative to the prayer window rather than as a
 * fixed clock time — so it follows the times as they drift through the year.
 */
export type AlarmRule = 'start+15' | 'end-30' | 'end-15';

export const ALARM_RULES: { id: AlarmRule; label: string; hint: string }[] = [
  { id: 'start+15', label: '15 min after it starts', hint: 'A nudge once the window opens' },
  { id: 'end-30', label: '30 min before it ends', hint: 'Time left to pray unhurried' },
  { id: 'end-15', label: '15 min before it ends', hint: 'Last call before the window closes' },
];

export interface PrayerSettings {
  method: number;
  madhab: number;
  notificationsEnabled: boolean;
  mutedPrayers: PrayerName[];
  /** Per-prayer alarm rule; a missing entry means no alarm for that prayer. */
  alarms: Partial<Record<PrayerName, AlarmRule>>;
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
