// ── Prayer times service ─────────────────────────────────────────────
// Talks directly to the free, public, no-key Aladhan API
// (https://aladhan.com/prayer-times-api). No backend required.

export type PrayerName = 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';
export const PRAYER_ORDER: PrayerName[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

/** Serializable — safe to JSON.stringify into AsyncStorage / read from the widget. */
export interface RawTimings {
  dateISO: string; // YYYY-MM-DD the timings were computed for (device-local)
  gregorianReadable: string; // "14 Jul 2026"
  hijri: string; // "29 Muharram 1448"
  timezone: string;
  latitude: number;
  longitude: number;
  locationLabel: string; // human label ("Dhaka, BD" or "My location")
  // Each is an "HH:MM" 24h string in the location's local time.
  timings: Record<string, string>;
}

export interface PrayerWindow {
  name: PrayerName;
  time: string; // "HH:MM"
  start: Date;
  end: Date;
  midnight?: Date; // Islamic midnight (for Isha only)
}

export interface NextPrayer {
  name: PrayerName;
  time: string;
  start: Date;
  isTomorrow: boolean;
}

// Aladhan calculation methods (subset of the most-used ones).
export const CALC_METHODS: { id: number; name: string }[] = [
  { id: 3, name: 'Muslim World League' },
  { id: 2, name: 'ISNA (North America)' },
  { id: 5, name: 'Egyptian General Authority' },
  { id: 4, name: 'Umm al-Qura (Makkah)' },
  { id: 1, name: 'Univ. of Islamic Sciences, Karachi' },
  { id: 8, name: 'Gulf Region' },
  { id: 9, name: 'Kuwait' },
  { id: 10, name: 'Qatar' },
  { id: 11, name: 'Singapore' },
  { id: 12, name: 'UOIF (France)' },
  { id: 13, name: 'Diyanet (Turkey)' },
  { id: 15, name: 'Moonsighting Committee' },
];

// Hanafi first, and the default: it is the madhab of most of DeenQuest's
// users. The ids are Aladhan's `school` parameter and must not be renumbered.
export const MADHABS: { id: number; name: string }[] = [
  { id: 1, name: 'Hanafi' },
  { id: 0, name: 'Standard (Shafiʿi, Maliki, Hanbali)' },
];

export const DEFAULT_METHOD = 3;
export const DEFAULT_MADHAB = 1;

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

/** Format a JS Date as DD-MM-YYYY for the Aladhan path. */
function toAladhanDate(d: Date): string {
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()}`;
}

/** Local YYYY-MM-DD (not UTC — avoids the day shifting near midnight). */
export function localISODate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

async function getJson(url: string, timeoutMs = 15000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json?.code !== 200 || !json?.data) throw new Error('Bad API response');
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchTimings(opts: {
  latitude: number;
  longitude: number;
  method?: number;
  madhab?: number;
  date?: Date;
  locationLabel?: string;
}): Promise<RawTimings> {
  const date = opts.date ?? new Date();
  const method = opts.method ?? DEFAULT_METHOD;
  const school = opts.madhab ?? DEFAULT_MADHAB;
  const url =
    `https://api.aladhan.com/v1/timings/${toAladhanDate(date)}` +
    `?latitude=${opts.latitude}&longitude=${opts.longitude}&method=${method}&school=${school}`;

  const data = await getJson(url);
  return {
    dateISO: localISODate(date),
    gregorianReadable: data.date?.readable ?? '',
    hijri: formatHijri(data.date?.hijri),
    timezone: data.meta?.timezone ?? '',
    latitude: opts.latitude,
    longitude: opts.longitude,
    locationLabel: opts.locationLabel ?? 'My location',
    timings: data.timings ?? {},
  };
}

/**
 * A whole month of timings in one request (Aladhan's calendar endpoint).
 *
 * Used to build the reminder schedule: the alarm receiver must be able to find
 * the next prayer with no network, so the app caches ahead rather than fetching
 * at fire time. Same API, same method/madhab/location — no second source of
 * truth for the times.
 */
export async function fetchMonthTimings(opts: {
  latitude: number;
  longitude: number;
  year: number;
  month: number; // 1-12
  method?: number;
  madhab?: number;
  locationLabel?: string;
}): Promise<RawTimings[]> {
  const method = opts.method ?? DEFAULT_METHOD;
  const school = opts.madhab ?? DEFAULT_MADHAB;
  const url =
    `https://api.aladhan.com/v1/calendar/${opts.year}/${opts.month}` +
    `?latitude=${opts.latitude}&longitude=${opts.longitude}&method=${method}&school=${school}`;

  const data = await getJson(url);
  if (!Array.isArray(data)) throw new Error('Bad calendar response');

  return data
    .map((day: any): RawTimings | null => {
      // Aladhan returns the day as DD-MM-YYYY; we key the cache by local ISO.
      const gd: string = day?.date?.gregorian?.date ?? '';
      const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(gd);
      if (!m) return null;
      return {
        dateISO: `${m[3]}-${m[2]}-${m[1]}`,
        gregorianReadable: day.date?.readable ?? '',
        hijri: formatHijri(day.date?.hijri),
        timezone: day.meta?.timezone ?? '',
        latitude: opts.latitude,
        longitude: opts.longitude,
        locationLabel: opts.locationLabel ?? 'My location',
        timings: day.timings ?? {},
      };
    })
    .filter((d): d is RawTimings => d !== null);
}

function formatHijri(h: any): string {
  if (!h) return '';
  const day = h.day ?? '';
  const month = h.month?.en ?? '';
  const year = h.year ?? '';
  return `${day} ${month} ${year}`.trim();
}

/** Strip a "(BST)"/"(+06)" suffix and return {h, m} from an "HH:MM" string. */
function parseHM(hhmm: string): { h: number; m: number } | null {
  const match = /(\d{1,2}):(\d{2})/.exec(hhmm ?? '');
  if (!match) return null;
  return { h: parseInt(match[1], 10), m: parseInt(match[2], 10) };
}

/** Build a Date at HH:MM on the given base day (device-local time). */
function timeToDate(base: Date, hhmm: string): Date | null {
  const hm = parseHM(hhmm);
  if (!hm) return null;
  const d = new Date(base);
  d.setHours(hm.h, hm.m, 0, 0);
  return d;
}

/**
 * Turn the serializable timings into the 5 prayer windows (with real Dates).
 * Each window ends when the next prayer begins, except: Fajr ends at Sunrise,
 * Asr ends 15 min before Maghrib (the sunset makruh), and Isha ends at Fajr
 * (next day). Islamic midnight is stored for informational display.
 */
export function buildPrayerWindows(raw: RawTimings): PrayerWindow[] {
  const base = new Date(`${raw.dateISO}T00:00:00`);
  const t = raw.timings;
  const fajr = timeToDate(base, t.Fajr);
  const sunrise = timeToDate(base, t.Sunrise);
  const dhuhr = timeToDate(base, t.Dhuhr);
  const asr = timeToDate(base, t.Asr);
  const maghrib = timeToDate(base, t.Maghrib);
  const isha = timeToDate(base, t.Isha);

  // Islamic midnight (preferred end of Isha). Aladhan returns it after midnight,
  // so if it is earlier than Isha we roll it to the next day.
  let midnight = timeToDate(base, t.Midnight);
  if (midnight && isha && midnight <= isha) {
    midnight = new Date(midnight.getTime() + 24 * 3600_000);
  }

  // Isha ends at Fajr (next day), but we store midnight for display
  const fajrNextDay = fajr ? new Date(fajr.getTime() + 24 * 3600_000) : null;
  const ishaEnd = fajrNextDay ?? (isha ? new Date(isha.getTime() + 5 * 3600_000) : new Date(base));

  const windows: PrayerWindow[] = [];
  if (fajr && sunrise) windows.push({ name: 'Fajr', time: t.Fajr, start: fajr, end: sunrise });
  if (dhuhr && asr) windows.push({ name: 'Dhuhr', time: t.Dhuhr, start: dhuhr, end: asr });
  // Asr ends where the sunset makruh begins, the same way Fajr ends at
  // sunrise: the discouraged stretch sits *after* the window on both rows,
  // never inside it, so the window only ever shows time you can start praying.
  if (asr && maghrib) {
    const asrEnd = new Date(Math.max(asr.getTime(), maghrib.getTime() - MAKRUH_SUNSET_MIN * 60000));
    windows.push({ name: 'Asr', time: t.Asr, start: asr, end: asrEnd });
  }
  if (maghrib && isha) windows.push({ name: 'Maghrib', time: t.Maghrib, start: maghrib, end: isha });
  if (isha) windows.push({ name: 'Isha', time: t.Isha, start: isha, end: ishaEnd, midnight: midnight ?? undefined });
  return windows;
}

// ── Alarm targets: the five prayers plus Tahajjud ────────────────────

/**
 * Everything a user can set an alarm for. Tahajjud is not one of the five and
 * never gets a prayer-time notification — it only exists as an alarm someone
 * chose, so nobody is pinged at 3 AM unasked.
 */
export type AlarmTarget = PrayerName | 'Tahajjud';

/** Display order: Tahajjud sits before Fajr, where it falls in the night. */
export const ALARM_TARGETS: AlarmTarget[] = ['Tahajjud', ...PRAYER_ORDER];

/** A window an alarm can be placed in. Every PrayerWindow is one. */
export interface AlarmWindow {
  name: AlarmTarget;
  start: Date;
  end: Date;
  midnight?: Date;
  /**
   * The earliest an end-anchored alarm may land, when that is earlier than
   * `start`. Only Tahajjud sets it: "an hour before Fajr" is a sensible
   * wake-up even when the night's last third is shorter than an hour.
   */
  floor?: Date;
}

/**
 * Tahajjud for a date: the last third of the night that ENDS at that date's
 * Fajr — so the window for "today" is the one before today's Fajr, which keeps
 * it on the same day as the Fajr row it sits above.
 *
 * The night runs Maghrib → Fajr. The previous evening's Maghrib is taken as
 * this day's minus 24 h; it moves about a minute a day, so the window's start
 * can be a minute off, while its end — the Fajr the alarm counts back from —
 * is exact.
 */
export function tahajjudWindow(raw: RawTimings): AlarmWindow | null {
  const base = new Date(`${raw.dateISO}T00:00:00`);
  if (Number.isNaN(base.getTime())) return null;
  const fajr = timeToDate(base, raw.timings.Fajr);
  const maghrib = timeToDate(base, raw.timings.Maghrib);
  const isha = timeToDate(base, raw.timings.Isha);
  if (!fajr || !maghrib) return null;

  const DAY = 24 * 3600_000;
  const nightStart = maghrib.getTime() - DAY;
  const nightMs = fajr.getTime() - nightStart;
  if (nightMs <= 0) return null;

  // Whole minutes, so the window reads as clock times everywhere it shows.
  const startMs = Math.floor((fajr.getTime() - nightMs / 3) / 60_000) * 60_000;
  const floorMs = isha ? isha.getTime() - DAY : nightStart;
  return {
    name: 'Tahajjud',
    start: new Date(startMs),
    end: fajr,
    floor: new Date(Math.min(floorMs, startMs)),
  };
}

/**
 * The five prayer start times for a day, as real Dates.
 *
 * Shares timeToDate with buildPrayerWindows so the reminder schedule and the
 * on-screen prayer list can never disagree about when a prayer begins. Entries
 * whose time is missing or unparseable are dropped rather than guessed.
 */
export function prayerStartTimes(raw: RawTimings): { name: PrayerName; start: Date }[] {
  const base = new Date(`${raw.dateISO}T00:00:00`);
  if (Number.isNaN(base.getTime())) return [];
  const out: { name: PrayerName; start: Date }[] = [];
  for (const name of PRAYER_ORDER) {
    const start = timeToDate(base, raw.timings[name]);
    if (start) out.push({ name, start });
  }
  return out;
}

/**
 * The three periods in which prayer is discouraged (makruh): while the sun is
 * rising, while it stands at its zenith, and while it is setting.
 *
 * The durations are the conventional approximations — the API gives us the
 * boundary times, not the sun's angle — and they are defined here once so the
 * Home card and the Salah list can never disagree about them.
 */
export const MAKRUH_SUNRISE_MIN = 15;
export const MAKRUH_ZENITH_MIN = 10;
export const MAKRUH_SUNSET_MIN = 15;

export interface MakruhWindow {
  start: Date;
  end: Date;
  /** Which period this is — the UI translates from this, not from `reason`. */
  key: 'sunrise' | 'zenith' | 'sunset';
  /** Short reason, e.g. "sunrise" — suitable for "Avoid … (sunrise)". */
  reason: string;
  /** Sentence form for when the user is currently inside the window. */
  nowLabel: string;
}

/**
 * The discouraged period attached to a given prayer's row, or null.
 *
 * Anchored to the prayer whose row should carry the warning: Fajr's ends at
 * sunrise, Dhuhr's begins just before it, and Asr's ends at sunset.
 */
export function makruhForPrayer(
  windows: PrayerWindow[],
  name: PrayerName,
): MakruhWindow | null {
  const find = (n: PrayerName) => windows.find((w) => w.name === n);

  if (name === 'Fajr') {
    const fajr = find('Fajr');
    if (!fajr) return null;
    return {
      start: fajr.end, // Fajr's window ends at sunrise
      end: new Date(fajr.end.getTime() + MAKRUH_SUNRISE_MIN * 60000),
      key: 'sunrise',
      reason: 'sunrise',
      nowLabel: 'Prayer is discouraged until the sun has risen',
    };
  }

  if (name === 'Dhuhr') {
    const dhuhr = find('Dhuhr');
    if (!dhuhr) return null;
    return {
      start: new Date(dhuhr.start.getTime() - MAKRUH_ZENITH_MIN * 60000),
      end: dhuhr.start,
      key: 'zenith',
      reason: 'midday sun',
      nowLabel: 'Prayer is discouraged until Dhuhr begins',
    };
  }

  if (name === 'Asr') {
    const asr = find('Asr');
    if (!asr) return null;
    return {
      start: asr.end, // Asr's window ends where the sunset period begins
      end: new Date(asr.end.getTime() + MAKRUH_SUNSET_MIN * 60000),
      key: 'sunset',
      reason: 'sunset',
      nowLabel: 'Prayer is discouraged until the sun has set',
    };
  }

  return null;
}

/** The discouraged window containing `now`, if any — for a live warning. */
export function currentMakruh(
  windows: PrayerWindow[],
  now: Date = new Date(),
): MakruhWindow | null {
  for (const name of ['Fajr', 'Dhuhr', 'Asr'] as PrayerName[]) {
    const m = makruhForPrayer(windows, name);
    if (m && now >= m.start && now < m.end) return m;
  }
  return null;
}

/**
 * The discouraged window the user is in, or the next one still to come today.
 *
 * Surfaces exist to warn *before* the window opens, not only once it is too
 * late — so a caller can say "no prayer 6:12–6:27" ahead of time. Null once
 * the day's last one (sunset) has passed; the next is tomorrow's sunrise.
 */
export function upcomingMakruh(
  windows: PrayerWindow[],
  now: Date = new Date(),
): MakruhWindow | null {
  const all = (['Fajr', 'Dhuhr', 'Asr'] as PrayerName[])
    .map((n) => makruhForPrayer(windows, n))
    .filter((m): m is MakruhWindow => m !== null)
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  return all.find((m) => now < m.end) ?? null;
}

/** The prayer whose window currently contains `now` (or null in the gaps). */
export function getActivePrayer(windows: PrayerWindow[], now: Date = new Date()): PrayerWindow | null {
  return windows.find((w) => now >= w.start && now < w.end) ?? null;
}

/**
 * The next upcoming prayer. After Isha the next is tomorrow's Fajr, which we
 * approximate as today's Fajr + 24h (drift is ~1 min/day — fine for a countdown).
 */
export function getNextPrayer(windows: PrayerWindow[], now: Date = new Date()): NextPrayer | null {
  const upcoming = windows.find((w) => w.start > now);
  if (upcoming) {
    return { name: upcoming.name, time: upcoming.time, start: upcoming.start, isTomorrow: false };
  }
  const fajr = windows.find((w) => w.name === 'Fajr');
  if (!fajr) return null;
  return {
    name: 'Fajr',
    time: fajr.time,
    start: new Date(fajr.start.getTime() + 24 * 3600_000),
    isTomorrow: true,
  };
}

/** "1h 23m" / "23m" / "<1m" from a millisecond duration. */
export function formatRemaining(ms: number): string {
  if (ms <= 0) return 'now';
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return '<1m';
}

/** "3:45 PM" from an "HH:MM" 24h string. */
export function to12h(hhmm: string): string {
  const hm = parseHM(hhmm);
  if (!hm) return hhmm;
  const period = hm.h >= 12 ? 'PM' : 'AM';
  const h12 = hm.h % 12 === 0 ? 12 : hm.h % 12;
  return `${h12}:${pad2(hm.m)} ${period}`;
}
