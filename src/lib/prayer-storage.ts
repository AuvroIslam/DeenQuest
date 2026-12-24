// ── Prayer settings + cache (AsyncStorage) ───────────────────────────
// Shared by the app UI, the notification scheduler, and the widget's
// headless task handler, so everything reads the same source of truth.

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ALARM_TARGETS, AlarmTarget, DEFAULT_MADHAB, DEFAULT_METHOD, PrayerName, RawTimings,
} from '../services/prayer-api';

const LOC_KEY = '@deenquest/prayer_location';
const SETTINGS_KEY = '@deenquest/prayer_settings';
const CACHE_KEY = '@deenquest/prayer_cache';
const CALENDAR_KEY = '@deenquest/prayer_calendar';

export interface PrayerLocation {
  latitude: number;
  longitude: number;
  label: string;
  /**
   * How it was chosen. `gps` follows the phone as it travels (see
   * followDeviceLocation); `city` was typed in and stays put. Missing on
   * locations saved by older builds, which are treated as `gps` — almost
   * everyone set up with "Use my location", and a typed city is only ever
   * replaced when the phone is well outside it.
   */
  source?: 'gps' | 'city';
}

/** Same place for prayer-time purposes: within ~1 km. */
export function sameSpot(
  a: Pick<PrayerLocation, 'latitude' | 'longitude'>,
  b: Pick<PrayerLocation, 'latitude' | 'longitude'>,
): boolean {
  return a.latitude.toFixed(2) === b.latitude.toFixed(2)
    && a.longitude.toFixed(2) === b.longitude.toFixed(2);
}

// Screens already on show (Home's prayer card, the Salah list) re-read when
// the location changes underneath them — e.g. the app noticed the user has
// travelled while they were looking at it.
type LocationListener = (loc: PrayerLocation) => void;
const locationListeners = new Set<LocationListener>();

export function onPrayerLocationChange(listener: LocationListener): () => void {
  locationListeners.add(listener);
  return () => { locationListeners.delete(listener); };
}

/**
 * Which edge of the prayer window an alarm counts from.
 *
 * `end` is the *usable* end, which is not always the next prayer: for Asr it
 * is where the discouraged sunset period begins (the window itself ends there),
 * and for Isha it is Islamic midnight. `last` is Isha's true final boundary (Fajr) — the last-chance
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
   * Alarms the user set themselves — any number per prayer, plus Tahajjud —
   * each as an anchor plus an offset.
   *
   * Stored relative to the window rather than as a clock time so the alarm
   * follows the prayer through the year instead of drifting out of its window —
   * prayer times move about a minute a day, and the window's length breathes
   * with the season. A missing entry or an empty list means no alarm.
   */
  alarms: AlarmMap;
}

export type AlarmMap = Partial<Record<AlarmTarget, PrayerAlarm[]>>;

/** How many alarms are set across every prayer. */
export function alarmCount(alarms: AlarmMap | undefined): number {
  return Object.values(alarms ?? {}).reduce((n, list) => n + (list?.length ?? 0), 0);
}

export const DEFAULT_SETTINGS: PrayerSettings = {
  method: DEFAULT_METHOD,
  madhab: DEFAULT_MADHAB,
  notificationsEnabled: true,
  mutedPrayers: [],
  alarms: {},
};

/**
 * Coordinates are kept to 2 decimals (about 1 km): city level, as the privacy
 * policy promises, and still far finer than prayer times need (a minute per
 * 15–25 km). Applied on read too, so a precise fix saved by an older build is
 * coarsened before it is used or sent anywhere.
 */
const coarse = (n: number) => Math.round(n * 100) / 100;
function coarsen(loc: PrayerLocation): PrayerLocation {
  return { ...loc, latitude: coarse(loc.latitude), longitude: coarse(loc.longitude) };
}

export async function getPrayerLocation(): Promise<PrayerLocation | null> {
  try {
    const raw = await AsyncStorage.getItem(LOC_KEY);
    return raw ? coarsen(JSON.parse(raw) as PrayerLocation) : null;
  } catch {
    return null;
  }
}

export async function setPrayerLocation(input: PrayerLocation): Promise<void> {
  const loc = coarsen(input);
  await AsyncStorage.setItem(LOC_KEY, JSON.stringify(loc)).catch(() => {});
  for (const listener of locationListeners) {
    try { listener(loc); } catch { /* a screen's problem, not the save's */ }
  }
}

/** One stored alarm in any shape a build has ever written, or null. */
function normalizeOne(value: unknown): PrayerAlarm | null {
  // The first build stored a bare number: minutes after the prayer's start.
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { anchor: 'start', minutes: Math.max(0, Math.round(value)) };
  }
  if (value && typeof value === 'object') {
    const { anchor, minutes } = value as Partial<PrayerAlarm>;
    const known = anchor === 'start' || anchor === 'end' || anchor === 'last';
    if (known && typeof minutes === 'number' && Number.isFinite(minutes)) {
      return { anchor, minutes: Math.max(0, Math.round(minutes)) };
    }
  }
  return null;
}

/**
 * Read alarms back in the current shape: a list per prayer.
 *
 * Earlier builds held one alarm per prayer — a bare number, then an
 * `{anchor, minutes}` object — so those are carried over as a one-item list
 * rather than silently losing the alarm. Anything unrecognisable is dropped
 * (a malformed entry would otherwise arm at NaN), and so are duplicates.
 */
export function normalizeAlarms(raw: unknown): AlarmMap {
  if (!raw || typeof raw !== 'object') return {};
  const out: AlarmMap = {};

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const name = ALARM_TARGETS.find((p) => p === key);
    if (!name) continue;

    const list: PrayerAlarm[] = [];
    for (const item of Array.isArray(value) ? value : [value]) {
      const alarm = normalizeOne(item);
      if (alarm && !list.some((a) => a.anchor === alarm.anchor && a.minutes === alarm.minutes)) {
        list.push(alarm);
      }
    }
    if (list.length) out[name] = list;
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

// ── Alarm reliability guide ──────────────────────────────────────────

const ALARM_GUIDE_KEY = '@deenquest/alarm_guide';

export interface AlarmGuideState {
  /** Shown automatically once, after the first alarm is set. */
  seen: boolean;
  /**
   * The user says they allowed autostart / background start. Android has no
   * API to read this OEM setting back, so their word is all there is.
   */
  autostartDone: boolean;
}

export async function getAlarmGuide(): Promise<AlarmGuideState> {
  try {
    const raw = await AsyncStorage.getItem(ALARM_GUIDE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<AlarmGuideState>) : {};
    return { seen: !!parsed.seen, autostartDone: !!parsed.autostartDone };
  } catch {
    return { seen: false, autostartDone: false };
  }
}

export async function updateAlarmGuide(patch: Partial<AlarmGuideState>): Promise<void> {
  const next = { ...(await getAlarmGuide()), ...patch };
  await AsyncStorage.setItem(ALARM_GUIDE_KEY, JSON.stringify(next)).catch(() => {});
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
