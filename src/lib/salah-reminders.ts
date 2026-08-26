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
  buildPrayerWindows,
  fetchMonthTimings,
  localISODate,
  MAKRUH_SUNSET_MIN,
  PRAYER_ORDER,
  PrayerName,
  prayerStartTimes,
  PrayerWindow,
  RawTimings,
} from '../services/prayer-api';
import {
  calendarKey,
  getPrayerCalendar,
  getPrayerLocation,
  getPrayerSettings,
  PrayerAlarm,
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

// ── Where a user's alarm sits inside its prayer window ───────────────

/**
 * The instant an end-anchored alarm counts back from — the last moment the
 * prayer is still comfortably prayable, which is not always the next prayer:
 *
 *   - **Asr** ends for our purposes when the discouraged sunset period begins,
 *     15 minutes before Maghrib. An alarm inside that stretch would be calling
 *     the user to a prayer they should no longer be starting.
 *   - **Isha** ends at Islamic midnight, the preferred deadline the Salah list
 *     already shows. Its true end is Fajr, reachable through the `last` anchor.
 *   - Everything else ends where the next prayer begins.
 */
export function alarmEndFor(w: PrayerWindow): Date {
  if (w.name === 'Asr') return new Date(w.end.getTime() - MAKRUH_SUNSET_MIN * 60_000);
  if (w.name === 'Isha' && w.midnight) return w.midnight;
  return w.end;
}

export interface AlarmOption extends PrayerAlarm {
  /** i18n key for the picker's label; the sheet fills in the numbers. */
  labelKey: 'pa.afterStart' | 'pa.beforeEnd' | 'pa.lastChance';
  /**
   * What the label calls the end of the window. Naming the actual anchor is
   * what lets the picker drop its explanations: Asr's end is where prayer
   * becomes forbidden, Isha's is the preferred deadline.
   */
  endKey?: 'pa.endAsr' | 'pa.endIsha' | 'pa.endOther';
}

function endKeyFor(name: PrayerName): AlarmOption['endKey'] {
  if (name === 'Asr') return 'pa.endAsr';
  if (name === 'Isha') return 'pa.endIsha';
  return 'pa.endOther';
}

/**
 * The stops a user can place an alarm on, in window order.
 *
 * Isha alone gets a fifth: its window runs past midnight to Fajr, so someone
 * who has not prayed by the preferred deadline still has hours left, and this
 * is the alarm that catches them before the window really closes.
 */
export function alarmOptionsFor(name: PrayerName): AlarmOption[] {
  const endKey = endKeyFor(name);
  const options: AlarmOption[] = [
    { anchor: 'start', minutes: 15, labelKey: 'pa.afterStart' },
    { anchor: 'start', minutes: 30, labelKey: 'pa.afterStart' },
    { anchor: 'end', minutes: 30, labelKey: 'pa.beforeEnd', endKey },
    { anchor: 'end', minutes: 15, labelKey: 'pa.beforeEnd', endKey },
  ];
  if (name === 'Isha') {
    options.push({ anchor: 'last', minutes: 15, labelKey: 'pa.lastChance' });
  }
  return options;
}

export function sameAlarm(a: PrayerAlarm | undefined, b: PrayerAlarm | undefined): boolean {
  return !!a && !!b && a.anchor === b.anchor && a.minutes === b.minutes;
}

/**
 * Turn a stored alarm into an actual instant for one day's window.
 *
 * The single implementation behind both the picker's preview and the schedule
 * itself, so what the sheet promises is exactly what gets armed.
 *
 * `clamped` reports that the window was too short to honour the offset — a
 * 30-minute lead needs a window longer than 30 minutes, which is not
 * guaranteed for Fajr or Maghrib at high latitudes. Rather than firing outside
 * the window (useless, and for Asr actively wrong), it falls back to the
 * middle of whatever window there is.
 */
export function resolveAlarmTime(
  w: PrayerWindow,
  alarm: PrayerAlarm,
): { at: number; clamped: boolean } {
  const start = w.start.getTime();
  // The bound is the usable end even for a start-anchored alarm: "30 min after
  // Asr starts" must still land before the sunset period opens.
  const bound = (alarm.anchor === 'last' ? w.end : alarmEndFor(w)).getTime();
  const offsetMs = Math.max(0, alarm.minutes) * 60_000;
  const span = bound - start;

  if (span <= 0) return { at: start, clamped: true };
  if (span <= offsetMs) {
    // Rounded down to the minute so a clamped alarm still reads as a clock time.
    return { at: start + Math.floor(span / 2 / 60_000) * 60_000, clamped: true };
  }
  return {
    at: alarm.anchor === 'start' ? start + offsetMs : bound - offsetMs,
    clamped: false,
  };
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
    }

    // Alarms are resolved against the day's own window, not just its start —
    // an end-anchored one has to move with both edges. That is what keeps
    // "30 min before Asr ends" 30 minutes before the end all year, instead of
    // creeping out of the window as the window's length changes.
    for (const w of buildPrayerWindows(day)) {
      const alarm = alarms[w.name];
      if (!alarm) continue;
      const { at } = resolveAlarmTime(w, alarm);
      if (at > now.getTime()) out.push({ n: w.name, t: at, k: 'ring' });
    }
  }

  // Ring before notify on a tie, then drop the loser: native arms one alarm at
  // a time, so two instants sharing a millisecond can only ever fire once — and
  // between a ring and a quiet notification, the ring is the one to keep.
  out.sort((a, b) => a.t - b.t || (a.k === b.k ? 0 : a.k === 'ring' ? -1 : 1));
  const unique = out.filter((x, i) => i === 0 || x.t !== out[i - 1].t);
  return unique.slice(0, MAX_INSTANTS);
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

/**
 * Whether Android will let us arm an *exact* alarm right now.
 *
 * This is not cosmetic for the ringing alarms a user sets inside a prayer
 * window: Android 12+ only exempts an exact-alarm-triggered receiver from the
 * background foreground-service ban, so without the permission the ring service
 * cannot start and the alarm degrades to a notification at a loose time. Any
 * platform without the concept (iOS, pre-Android 12) reports true.
 */
export async function canScheduleExactAlarms(): Promise<boolean> {
  if (!nativeRemindersAvailable()) return true;
  const status = await getReminderStatus();
  // A failed status read must not lock the user out of setting an alarm.
  return status ? status.canScheduleExact : true;
}

/** Opens Android's "Alarms & reminders" screen. False if there is none. */
export async function openExactAlarmSettings(): Promise<boolean> {
  if (!nativeRemindersAvailable()) return false;
  return SalahAlarmModule!.openExactAlarmSettings().catch(() => false);
}

export { PRAYER_ORDER };
