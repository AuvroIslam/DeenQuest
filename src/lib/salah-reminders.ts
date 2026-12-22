// ── Dynamic salah reminders ──────────────────────────────────────────
// JS owns the prayer-time calculation; native owns "arm exactly one alarm for
// the next prayer, then chain to the one after". This module is the seam.
//
// The alarm receiver cannot reach the network, so the schedule is pre-computed
// here and cached ahead. Note the distinction the spec draws: the cached
// *schedule* spans weeks (that is what makes reminders survive offline and a
// long spell without opening the app), while only ever ONE alarm is armed.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import {
  ALARM_TARGETS,
  AlarmTarget,
  AlarmWindow,
  buildPrayerWindows,
  fetchMonthTimings,
  localISODate,
  PRAYER_ORDER,
  prayerStartTimes,
  RawTimings,
  tahajjudWindow,
  to12h,
} from '../services/prayer-api';
import { Lang, loadLanguage, prayerName, translate } from './i18n';
import {
  ensureIosAlarmAuth, IOS_ALARM_DAYS, IOS_ALARM_MAX, iosAlarmsSupported, openIosAlarmSettings, setIosAlarms,
  testIosAlarm,
} from './ios-alarms';
import { cancelIosPrayerNotifications, scheduleIosPrayerNotifications } from './ios-reminders';
import {
  alarmCount,
  AlarmMap,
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
    setSalahSchedule(scheduleJson: string, bodiesJson: string, labelsJson: string): Promise<ArmResult>;
    setRemindersEnabled(enabled: boolean): Promise<ArmResult>;
    refreshReminders(): Promise<ArmResult>;
    getReminderStatus(): Promise<ReminderStatus>;
    openExactAlarmSettings(): Promise<boolean>;
    testAlarm(name: string, seconds: number): Promise<boolean>;
    getAlarmHealth(): Promise<AlarmHealth>;
    openFullScreenIntentSettings(): Promise<boolean>;
    openBatterySettings(): Promise<boolean>;
    openAutostartSettings(): Promise<boolean>;
  };
};

export interface ArmResult {
  armed: boolean;
  name: AlarmTarget | null;
  timeMs: number;
  exact: boolean;
  reason: string;
}

export interface ReminderStatus {
  enabled: boolean;
  canScheduleExact: boolean;
  armed: boolean;
  armedName: AlarmTarget | null;
  armedTime: number;
  armedExact: boolean;
  scheduleSize: number;
  horizon: number;
}

/**
 * Everything that decides whether an alarm will actually ring on this phone,
 * read straight from Android. See AlarmReliabilitySheet for how it is shown.
 */
export interface AlarmHealth {
  sdk: number;
  /** Build.MANUFACTURER, lower-cased: picks the brand-specific advice. */
  manufacturer: string;
  /** "Alarms & reminders". Without it an alarm does not ring at all. */
  canScheduleExact: boolean;
  /** Android 14+: whether the alarm may take over the lock screen. */
  canFullScreen: boolean;
  /** Exempt from battery optimisation ("Unrestricted" battery use). */
  ignoringBatteryOptimizations: boolean;
  /** Whether this brand has a known autostart / background-start screen. */
  hasAutostartScreen: boolean;
}

/** Refetch the calendar once it reaches within this many days of running out. */
const TOPUP_THRESHOLD_DAYS = 10;
/**
 * Upper bound on instants handed to native: two months of five notifications
 * plus ~90 alarms a day. Alarms are unlimited, so this is a backstop rather
 * than a design limit; at realistic counts the calendar, not this cap,
 * decides how long alarms keep ringing without the app being opened.
 */
const MAX_INSTANTS = 6000;

const BODY_KEY = {
  Tahajjud: 'alarm.body.Tahajjud',
  Fajr: 'alarm.body.Fajr',
  Dhuhr: 'alarm.body.Dhuhr',
  Asr: 'alarm.body.Asr',
  Maghrib: 'alarm.body.Maghrib',
  Isha: 'alarm.body.Isha',
} as const satisfies Record<AlarmTarget, string>;

/** The line under each alarm and notification, in the user's language. */
export function alarmBodies(lang: Lang): Record<AlarmTarget, string> {
  const out = {} as Record<AlarmTarget, string>;
  for (const name of ALARM_TARGETS) out[name] = translate(lang, BODY_KEY[name]);
  return out;
}

/**
 * The words native draws on the alarm screen and notifications. Native has no
 * i18n of its own, so without this a Bangla user is woken in English.
 */
export function alarmLabels(lang: Lang, theme: 'light' | 'dark' = 'light') {
  const names = {} as Record<AlarmTarget, string>;
  for (const name of ALARM_TARGETS) names[name] = prayerName(lang, name);
  return {
    names,
    title: translate(lang, 'alarm.title'),
    dismiss: translate(lang, 'alarm.dismiss'),
    hint: translate(lang, 'alarm.hint'),
    // The full-screen alarm follows the app's light/dark choice.
    theme,
  };
}

/** Same key ThemeContext stores the choice under; light is the app default. */
const THEME_KEY = '@deenquest/theme';
async function loadTheme(): Promise<'light' | 'dark'> {
  const v = await AsyncStorage.getItem(THEME_KEY).catch(() => null);
  return v === 'dark' ? 'dark' : 'light';
}

/** Native reminders exist on Android only; iOS keeps the expo-notifications path. */
export function nativeRemindersAvailable(): boolean {
  return Platform.OS === 'android' && !!SalahAlarmModule;
}

/**
 * Whether this device can ring a user-set prayer alarm. Android: the native
 * ringer. iOS 26+: AlarmKit (ios-alarms.ts). Older iOS has no way for an app
 * to ring, so the alarm buttons stay hidden instead of saving alarms that
 * never ring; those users still get prayer notifications.
 */
export function alarmsSupported(): boolean {
  return nativeRemindersAvailable() || iosAlarmsSupported();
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
 *   - **Asr**'s window already stops where the discouraged sunset period
 *     begins (see buildPrayerWindows), so its end needs no adjustment here.
 *   - **Isha** ends at Islamic midnight, the preferred deadline the Salah list
 *     already shows. Its true end is Fajr, reachable through the `last` anchor.
 *   - **Tahajjud** ends at Fajr.
 *   - Everything else ends where the next prayer begins.
 */
export function alarmEndFor(w: AlarmWindow): Date {
  if (w.name === 'Isha' && w.midnight) return w.midnight;
  return w.end;
}

export type AlarmLabelKey =
  | 'pa.atStart' | 'pa.afterStart' | 'pa.beforeEnd' | 'pa.lastChance'
  | 'pa.lastThird' | 'pa.afterLastThird' | 'pa.beforeFajr';

/** How to put an alarm into words: an i18n key plus what fills it. */
export interface AlarmDescription {
  labelKey: AlarmLabelKey;
  minutes: number;
  /**
   * What the label calls the end of the window. Naming the actual anchor is
   * what lets the label stand without an explanation: Asr's end is where
   * prayer becomes forbidden, Isha's is the preferred deadline.
   */
  endKey?: 'pa.endAsr' | 'pa.endIsha' | 'pa.endOther';
}

/** "15 min after Fajr starts", "20 min before forbidden time", … */
export function describeAlarm(name: AlarmTarget, a: PrayerAlarm): AlarmDescription {
  const { minutes } = a;
  if (name === 'Tahajjud') {
    if (a.anchor === 'start') return { labelKey: minutes === 0 ? 'pa.lastThird' : 'pa.afterLastThird', minutes };
    return { labelKey: 'pa.beforeFajr', minutes };
  }
  if (a.anchor === 'start') return { labelKey: minutes === 0 ? 'pa.atStart' : 'pa.afterStart', minutes };
  if (a.anchor === 'last') return { labelKey: 'pa.lastChance', minutes };
  const endKey = name === 'Asr' ? 'pa.endAsr' : name === 'Isha' ? 'pa.endIsha' : 'pa.endOther';
  return { labelKey: 'pa.beforeEnd', minutes, endKey };
}

/** The dial moves in steps of this many minutes. */
export const DIAL_STEP_MIN = 5;

export interface DialTick {
  alarm: PrayerAlarm;
  /** Where it rings in this window, epoch ms. */
  at: number;
}

/**
 * Every position on the alarm dial for one window, earliest first, in
 * 5-minute steps.
 *
 * The first half of the window counts forward from the start ("25 min after
 * Dhuhr starts"), the second half counts back from the end ("20 min before Asr
 * ends"). That split is what lets a dial position become a *rule* rather than
 * a clock time: an alarm near the end stays near the end all year, however the
 * window's length changes with the seasons.
 *
 * The end is the window's real end — sunrise for Fajr, the sunset makruh for
 * Asr, Fajr for Tahajjud and for Isha (whose back half uses the `last` anchor,
 * so it can reach past the preferred deadline at midnight). A tick exactly on
 * the end is left out: an alarm as the prayer closes is too late to use.
 */
export function alarmTicksFor(w: AlarmWindow): DialTick[] {
  const start = w.start.getTime();
  const end = w.end.getTime();
  const spanMin = Math.floor((end - start) / 60_000);
  if (spanMin <= 0) return [];

  const endAnchor: PrayerAlarm['anchor'] = w.name === 'Isha' ? 'last' : 'end';
  const half = spanMin / 2;
  const ticks: DialTick[] = [];

  for (let m = 0; m <= half; m += DIAL_STEP_MIN) {
    ticks.push({ alarm: { anchor: 'start', minutes: m }, at: start + m * 60_000 });
  }
  const back: DialTick[] = [];
  for (let m = DIAL_STEP_MIN; spanMin - m > half; m += DIAL_STEP_MIN) {
    back.push({ alarm: { anchor: endAnchor, minutes: m }, at: end - m * 60_000 });
  }
  return [...ticks, ...back.reverse()];
}

/** The dial position closest to when `alarm` rings in this window. */
export function nearestTick(ticks: DialTick[], w: AlarmWindow, alarm: PrayerAlarm): number {
  if (!ticks.length) return 0;
  const exact = ticks.findIndex((t) => sameAlarm(t.alarm, alarm));
  if (exact >= 0) return exact;
  const at = resolveAlarmTime(w, alarm).at;
  let best = 0;
  for (let i = 1; i < ticks.length; i += 1) {
    if (Math.abs(ticks[i].at - at) < Math.abs(ticks[best].at - at)) best = i;
  }
  return best;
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
  w: AlarmWindow,
  alarm: PrayerAlarm,
): { at: number; clamped: boolean } {
  const start = w.start.getTime();
  // Only an `end` alarm counts back from the *preferred* end (Isha's midnight).
  // Every window already stops at its usable end — sunrise, the sunset makruh,
  // Fajr — so a start-anchored alarm may run up to that: Isha's dial reaches
  // past midnight, and "4 h 10 min after Isha starts" must not be cut short.
  const bound = (alarm.anchor === 'end' ? alarmEndFor(w) : w.end).getTime();
  // How far back an end-anchored alarm may reach: the window's own start for
  // the five prayers; for Tahajjud, back to Isha.
  const lower = Math.min(start, (w.floor ?? w.start).getTime());
  const offsetMs = Math.max(0, alarm.minutes) * 60_000;
  const span = bound - start;

  if (span <= 0) return { at: start, clamped: true };

  const fits = alarm.anchor === 'start'
    ? start + offsetMs < bound
    : bound - offsetMs > lower;
  if (!fits) {
    // Rounded down to the minute so a clamped alarm still reads as a clock time.
    return { at: start + Math.floor(span / 2 / 60_000) * 60_000, clamped: true };
  }
  return {
    at: alarm.anchor === 'start' ? start + offsetMs : bound - offsetMs,
    clamped: false,
  };
}

/** Every window a day offers an alarm in: Tahajjud, then the five prayers. */
export function alarmWindowsFor(day: RawTimings): AlarmWindow[] {
  const tahajjud = tahajjudWindow(day);
  return [...(tahajjud ? [tahajjud] : []), ...buildPrayerWindows(day)];
}

/**
 * The clock times a prayer's alarms resolve to in one window, earliest first —
 * what the Salah list shows under each prayer.
 */
export function alarmTimesFor(w: AlarmWindow, alarms: PrayerAlarm[] | undefined): number[] {
  const times = (alarms ?? []).map((a) => resolveAlarmTime(w, a).at);
  return [...new Set(times)].sort((a, b) => a - b);
}

/** What should happen when an instant comes due. */
export type InstantKind = 'notify' | 'ring';

export interface Instant {
  n: AlarmTarget;
  t: number;
  k: InstantKind;
}

/**
 * Every future thing DeenQuest has to wake up for, in one ascending list.
 *
 * Two kinds share the list so native only ever has to arm a single alarm per
 * kind for whichever comes first:
 *   - notify: a quiet notification when the prayer's time arrives
 *   - ring:   an alarm the user set inside that prayer's window (or for
 *             Tahajjud), which rings for real until dismissed
 */
export function buildInstants(
  days: RawTimings[],
  settings: Pick<PrayerSettings, 'notificationsEnabled' | 'mutedPrayers'> & { alarms?: AlarmMap },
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
    for (const w of alarmWindowsFor(day)) {
      for (const alarm of alarms[w.name] ?? []) {
        const { at } = resolveAlarmTime(w, alarm);
        if (at > now.getTime()) out.push({ n: w.name, t: at, k: 'ring' });
      }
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
  if (Platform.OS === 'ios') {
    await syncIosReminders(settingsOverride).catch(() => {});
    return null;
  }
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
  const hasAlarms = alarmCount(settings.alarms) > 0;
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

  const lang = await loadLanguage();
  const theme = await loadTheme();
  try {
    return await SalahAlarmModule!.setSalahSchedule(
      JSON.stringify(instants),
      JSON.stringify(alarmBodies(lang)),
      JSON.stringify(alarmLabels(lang, theme)),
    );
  } catch {
    return null;
  }
}

function hhmm(t: number): string {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * iOS: the same calendar and the same instants as Android.
 *   - notify → dated local notifications (ios-reminders.ts)
 *   - ring   → AlarmKit alarms on iOS 26+ (ios-alarms.ts), armed two weeks
 *              ahead and rebuilt on every sync
 */
async function syncIosReminders(settingsOverride?: PrayerSettings): Promise<void> {
  const settings = settingsOverride ?? (await getPrayerSettings());
  const loc = await getPrayerLocation();
  if (!loc) {
    await cancelIosPrayerNotifications();
    await setIosAlarms([], '');
    return;
  }

  const days = await ensureCalendar(loc, settings);
  const lang = await loadLanguage();
  const instants = buildInstants(days, settings);

  // ── notifications ──
  if (!settings.notificationsEnabled) {
    await cancelIosPrayerNotifications();
  } else {
    const reminders = instants.filter((i) => i.k === 'notify');
    // Offline with no cache: keep whatever is already scheduled rather than
    // wiping the only reminders we have.
    if (reminders.length > 0) {
      const bodies = alarmBodies(lang);
      await scheduleIosPrayerNotifications(
        reminders,
        (r) => `${prayerName(lang, r.n)} — ${to12h(hhmm(r.t))}`,
        (r) => bodies[r.n],
      );
    }
  }

  // ── ringing alarms ──
  if (!iosAlarmsSupported()) return;
  const horizon = Date.now() + IOS_ALARM_DAYS * 24 * 60 * 60 * 1000;
  const rings = instants.filter((i) => i.k === 'ring' && i.t <= horizon).slice(0, IOS_ALARM_MAX);
  // Same offline rule: an empty calendar must not cancel alarms already armed.
  if (rings.length === 0 && alarmCount(settings.alarms) > 0 && days.length === 0) return;
  const labels = alarmLabels(lang);
  await setIosAlarms(
    rings.map((r) => ({ t: r.t, title: translate(lang, 'alarm.title', { name: labels.names[r.n] }) })),
    labels.dismiss,
  );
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
  // iOS 26+: AlarmKit's own permission plays the same role (asked here once).
  if (Platform.OS === 'ios') return iosAlarmsSupported() ? ensureIosAlarmAuth() : true;
  if (!nativeRemindersAvailable()) return true;
  const status = await getReminderStatus();
  // A failed status read must not lock the user out of setting an alarm.
  return status ? status.canScheduleExact : true;
}

/**
 * Ring a real alarm for `name` in `seconds`, through the exact path a prayer
 * alarm takes. Resolves false when it could not be armed exactly — the same
 * condition under which a real alarm would not ring.
 */
export async function testAlarm(name: AlarmTarget, seconds = 10): Promise<boolean> {
  if (Platform.OS === 'ios') {
    const lang = await loadLanguage();
    const labels = alarmLabels(lang);
    return testIosAlarm(seconds, translate(lang, 'alarm.title', { name: labels.names[name] }), labels.dismiss);
  }
  if (!nativeRemindersAvailable()) return false;
  return SalahAlarmModule!.testAlarm(name, seconds).catch(() => false);
}

/** Opens Android's "Alarms & reminders" screen. False if there is none. */
export async function openExactAlarmSettings(): Promise<boolean> {
  if (Platform.OS === 'ios') return openIosAlarmSettings();
  if (!nativeRemindersAvailable()) return false;
  return SalahAlarmModule!.openExactAlarmSettings().catch(() => false);
}

// ── Reliability: what can stop an alarm on this particular phone ─────

/** Null off Android, or when the native side predates these checks. */
export async function getAlarmHealth(): Promise<AlarmHealth | null> {
  if (!nativeRemindersAvailable() || !SalahAlarmModule!.getAlarmHealth) return null;
  return SalahAlarmModule!.getAlarmHealth().catch(() => null);
}

/** Android 14+'s "Full-screen notifications" switch for DeenQuest. */
export async function openFullScreenIntentSettings(): Promise<boolean> {
  if (!nativeRemindersAvailable()) return false;
  return SalahAlarmModule!.openFullScreenIntentSettings().catch(() => false);
}

/** DeenQuest's App info page, where Battery -> Unrestricted lives. */
export async function openBatterySettings(): Promise<boolean> {
  if (!nativeRemindersAvailable()) return false;
  return SalahAlarmModule!.openBatterySettings().catch(() => false);
}

/** The brand's autostart screen (Xiaomi, Oppo, Vivo...), else App info. */
export async function openAutostartSettings(): Promise<boolean> {
  if (!nativeRemindersAvailable()) return false;
  return SalahAlarmModule!.openAutostartSettings().catch(() => false);
}

export { PRAYER_ORDER };
