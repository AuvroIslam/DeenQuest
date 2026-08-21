// ── Dynamic salah reminders ──────────────────────────────────────────
// JS owns the prayer-time calculation; native owns "arm exactly one alarm for
// the next prayer, then chain to the one after". This module is the seam.
//
// The alarm receiver cannot reach the network, so the schedule is pre-computed
// here and cached ahead. Note the distinction the spec draws: the cached
// *schedule* spans weeks (that is what makes reminders survive offline and a
// long spell without opening the app), while only ever ONE alarm is armed.

import { NativeModules, Platform } from 'react-native';
import {
  fetchMonthTimings,
  localISODate,
  PRAYER_ORDER,
  PrayerName,
  prayerStartTimes,
  RawTimings,
} from '../services/prayer-api';
import {
  calendarKey,
  getPrayerCalendar,
  getPrayerLocation,
  getPrayerSettings,
  PrayerLocation,
  PrayerSettings,
  setPrayerCalendar,
} from './prayer-storage';

const { SalahAlarmModule } = NativeModules as {
  SalahAlarmModule?: {
    setSalahSchedule(scheduleJson: string, bodiesJson: string): Promise<ArmResult>;
    setRemindersEnabled(enabled: boolean): Promise<ArmResult>;
    refreshReminders(): Promise<ArmResult>;
    getReminderStatus(): Promise<ReminderStatus>;
    openExactAlarmSettings(): Promise<boolean>;
  };
};

export interface ArmResult {
  armed: boolean;
  name: PrayerName | null;
  timeMs: number;
  exact: boolean;
  reason: string;
}

export interface ReminderStatus {
  enabled: boolean;
  canScheduleExact: boolean;
  armed: boolean;
  armedName: PrayerName | null;
  armedTime: number;
  armedExact: boolean;
  scheduleSize: number;
  horizon: number;
}

/** Refetch the calendar once it reaches within this many days of running out. */
const TOPUP_THRESHOLD_DAYS = 10;
/** Upper bound on instants handed to native — roughly three months of prayers. */
const MAX_INSTANTS = 450;

export const ADHAN_BODY: Record<PrayerName, string> = {
  Fajr: 'Dawn prayer — the best of deeds. حي على الصلاة',
  Dhuhr: 'Midday prayer. Take a moment to stand before Allah.',
  Asr: 'Afternoon prayer. Guard your prayers, especially the middle one.',
  Maghrib: 'Sunset prayer. A blessed time for duʿa.',
  Isha: 'Night prayer. End your day with your Lord.',
};

/** Native reminders exist on Android only; iOS keeps the expo-notifications path. */
export function nativeRemindersAvailable(): boolean {
  return Platform.OS === 'android' && !!SalahAlarmModule;
}

function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

/**
 * Make sure the cached calendar covers the near future for the current
 * location/method/madhab. Returns the cache — possibly stale, if we are offline
 * — so callers can still build a schedule from whatever is known.
 */
async function ensureCalendar(
  loc: PrayerLocation,
  settings: PrayerSettings,
): Promise<RawTimings[]> {
  const key = calendarKey(loc, settings);
  const cached = await getPrayerCalendar();

  const today = localISODate();
  const lastDay = cached?.days?.length ? cached.days[cached.days.length - 1].dateISO : '';
  const threshold = localISODate(addDays(new Date(), TOPUP_THRESHOLD_DAYS));
  const stillValid = cached?.key === key && lastDay >= threshold;
  if (stillValid) return cached!.days;

  // Two months so a top-up near a month boundary still leaves weeks of runway.
  const now = new Date();
  const next = addDays(new Date(now.getFullYear(), now.getMonth(), 1), 32);
  try {
    const months = await Promise.all([
      fetchMonthTimings({
        latitude: loc.latitude, longitude: loc.longitude,
        year: now.getFullYear(), month: now.getMonth() + 1,
        method: settings.method, madhab: settings.madhab, locationLabel: loc.label,
      }),
      fetchMonthTimings({
        latitude: loc.latitude, longitude: loc.longitude,
        year: next.getFullYear(), month: next.getMonth() + 1,
        method: settings.method, madhab: settings.madhab, locationLabel: loc.label,
      }),
    ]);

    const byDate = new Map<string, RawTimings>();
    for (const day of months.flat()) byDate.set(day.dateISO, day);
    const days = [...byDate.values()]
      .filter((d) => d.dateISO >= today)
      .sort((a, b) => a.dateISO.localeCompare(b.dateISO));

    if (days.length) {
      await setPrayerCalendar({ key, days });
      return days;
    }
  } catch {
    // Offline or API trouble. Fall through to whatever we already have.
  }

  // A cache for different settings is worse than none: it would arm alarms at
  // the old location's times.
  return cached?.key === key ? (cached.days ?? []) : [];
}

/** What should happen when an instant comes due. */
export type InstantKind = 'notify' | 'ring';

export interface Instant {
  n: PrayerName;
  t: number;
  k: InstantKind;
}

/**
 * Every future thing DeenQuest has to wake up for, in one ascending list.
 *
 * Two kinds share the list so native only ever has to arm a single alarm for
 * whichever comes first:
 *   - `notify` — a quiet notification when the prayer's time arrives
 *   - `ring`   — an alarm the user set inside that prayer's window, which
 *                rings for real until dismissed
 */
export function buildInstants(
  days: RawTimings[],
  settings: Pick<PrayerSettings, 'notificationsEnabled' | 'mutedPrayers' | 'alarms'>,
  now: Date = new Date(),
): Instant[] {
  const muted = new Set(settings.mutedPrayers);
  const alarms = settings.alarms ?? {};
  const out: Instant[] = [];

  for (const day of days) {
    for (const { name, start } of prayerStartTimes(day)) {
      if (settings.notificationsEnabled && !muted.has(name)) {
        if (start.getTime() > now.getTime()) {
          out.push({ n: name, t: start.getTime(), k: 'notify' });
        }
      }

      // The offset is re-applied to each day's own start time, which is what
      // keeps a user's alarm inside the window as the prayer drifts.
      const offset = alarms[name];
      if (typeof offset === 'number') {
        const at = start.getTime() + offset * 60_000;
        if (at > now.getTime()) out.push({ n: name, t: at, k: 'ring' });
      }
    }
  }

  out.sort((a, b) => a.t - b.t);
  return out.slice(0, MAX_INSTANTS);
}

/**
 * Rebuild and hand down the schedule, then let native arm the next prayer.
 *
 * Safe to call as often as you like — native cancels before it arms, so this is
 * idempotent. Call it whenever anything that affects the times changes.
 */
export async function syncSalahReminders(
  settingsOverride?: PrayerSettings,
): Promise<ArmResult | null> {
  if (!nativeRemindersAvailable()) return null;

  const settings = settingsOverride ?? (await getPrayerSettings());
  const loc = await getPrayerLocation();

  // No location means no times to schedule against. Disable rather than leave
  // yesterday's alarms armed.
  if (!loc) {
    return SalahAlarmModule!.setRemindersEnabled(false).catch(() => null);
  }

  // The scheduler runs whenever there is anything at all to wake up for —
  // prayer notifications, alarms the user set, or both.
  const hasAlarms = Object.keys(settings.alarms ?? {}).length > 0;
  const active = settings.notificationsEnabled || hasAlarms;

  await SalahAlarmModule!.setRemindersEnabled(active).catch(() => {});
  if (!active) {
    return { armed: false, name: null, timeMs: 0, exact: false, reason: 'disabled' };
  }

  const days = await ensureCalendar(loc, settings);
  const instants = buildInstants(days, settings);

  // Opening the app offline with an empty cache must not destroy a schedule
  // native is already working through — that would silently end the reminder
  // chain precisely when we cannot rebuild it. Re-arm from what native has.
  if (instants.length === 0) {
    return SalahAlarmModule!.refreshReminders().catch(() => null);
  }

  try {
    return await SalahAlarmModule!.setSalahSchedule(
      JSON.stringify(instants),
      JSON.stringify(ADHAN_BODY),
    );
  } catch {
    return null;
  }
}

/** Flip the master switch. Off cancels the armed alarm immediately. */
export async function setRemindersEnabled(enabled: boolean): Promise<ArmResult | null> {
  if (!nativeRemindersAvailable()) return null;
  if (!enabled) {
    return SalahAlarmModule!.setRemindersEnabled(false).catch(() => null);
  }
  return syncSalahReminders();
}

/** Re-arm from the cached schedule without touching the network. */
export async function refreshReminders(): Promise<ArmResult | null> {
  if (!nativeRemindersAvailable()) return null;
  return SalahAlarmModule!.refreshReminders().catch(() => null);
}

export async function getReminderStatus(): Promise<ReminderStatus | null> {
  if (!nativeRemindersAvailable()) return null;
  return SalahAlarmModule!.getReminderStatus().catch(() => null);
}

/** Opens Android's "Alarms & reminders" screen. False if there is none. */
export async function openExactAlarmSettings(): Promise<boolean> {
  if (!nativeRemindersAvailable()) return false;
  return SalahAlarmModule!.openExactAlarmSettings().catch(() => false);
}

export { PRAYER_ORDER };
