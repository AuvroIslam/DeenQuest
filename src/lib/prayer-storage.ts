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

export interface PrayerSettings {
  method: number;
  madhab: number;
  notificationsEnabled: boolean;
  mutedPrayers: PrayerName[];
}

export const DEFAULT_SETTINGS: PrayerSettings = {
  method: DEFAULT_METHOD,
  madhab: DEFAULT_MADHAB,
  notificationsEnabled: true,
  mutedPrayers: [],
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
