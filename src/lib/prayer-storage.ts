// ── Prayer settings + cache (AsyncStorage) ───────────────────────────
// Shared by the app UI, the notification scheduler, and the widget's
// headless task handler, so everything reads the same source of truth.

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_MADHAB, DEFAULT_METHOD, PRAYER_ORDER, PrayerName, RawTimings,
} from '../services/prayer-api';

const LOC_KEY = '@deenquest/prayer_location';
const SETTINGS_KEY = '@deenquest/prayer_settings';
const CACHE_KEY = '@deenquest/prayer_cache';
const CALENDAR_KEY = '@deenquest/prayer_calendar';

export interface PrayerLocation {
  latitude: number;
  longitude: number;
  label: string;
}

/**
 * Which edge of the prayer window an alarm counts from.
 *
 * `end` is the *usable* end, which is not always the next prayer: for Asr it
 * stops where the discouraged sunset period begins, and for Isha it is Islamic
 * midnight. `last` is Isha's true final boundary (Fajr) — the last-chance
 * option. resolveAlarmTime() in lib/salah-reminders is the one implementation.
 */
export type AlarmAnchor = 'start' | 'end' | 'last';

export interface PrayerAlarm {
  anchor: AlarmAnchor;
  /** Minutes after the start, or before the end. Always positive. */
  minutes: number;
}

export interface PrayerSettings {
  method: number;
  madhab: number;
  /** Post a notification when each prayer's time arrives. */
  notificationsEnabled: boolean;
  mutedPrayers: PrayerName[];
  /**
   * Alarms the user set themselves, as an anchor plus an offset.
   *
   * Stored relative to the window rather than as a clock time so the alarm
   * follows the prayer through the year instead of drifting out of its window —
   * prayer times move about a minute a day, and the window's length breathes
   * with the season. A missing entry means no alarm.
   */
  alarms: Partial<Record<PrayerName, PrayerAlarm>>;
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

/**
 * Read alarms back in the current shape.
 *
 * An earlier build stored a bare number — minutes after the prayer's start —
 * so those profiles are carried over as start-anchored alarms rather than
 * silently losing the alarm. Anything unrecognisable is dropped: a malformed
 * entry would otherwise arm at NaN.
 */
function normalizeAlarms(raw: unknown): Partial<Record<PrayerName, PrayerAlarm>> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Partial<Record<PrayerName, PrayerAlarm>> = {};

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const name = PRAYER_ORDER.find((p) => p === key);
    if (!name) continue;

    if (typeof value === 'number' && Number.isFinite(value)) {
      out[name] = { anchor: 'start', minutes: Math.max(0, Math.round(value)) };
      continue;
    }
    if (value && typeof value === 'object') {
      const { anchor, minutes } = value as Partial<PrayerAlarm>;
      const known = anchor === 'start' || anchor === 'end' || anchor === 'last';
      if (known && typeof minutes === 'number' && Number.isFinite(minutes)) {
        out[name] = { anchor, minutes: Math.max(0, Math.round(minutes)) };
      }
    }
  }
  return out;
}

export async function getPrayerSettings(): Promise<PrayerSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PrayerSettings>;
    return { ...DEFAULT_SETTINGS, ...parsed, alarms: normalizeAlarms(parsed.alarms) };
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
