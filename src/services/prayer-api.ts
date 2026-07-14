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

export const MADHABS: { id: number; name: string }[] = [
  { id: 0, name: 'Standard (Shafiʿi, Maliki, Hanbali)' },
  { id: 1, name: 'Hanafi' },
];

export const DEFAULT_METHOD = 3;
export const DEFAULT_MADHAB = 0;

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
 * Each window ends when the next prayer begins; Fajr ends at Sunrise and Isha
 * ends at Islamic midnight (from Aladhan's `Midnight`, falling back to 00:00).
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

  // Islamic midnight (end of Isha). Aladhan returns it after midnight, so if it
  // is earlier than Isha we roll it to the next day.
  let midnight = timeToDate(base, t.Midnight);
  if (midnight && isha && midnight <= isha) {
    midnight = new Date(midnight.getTime() + 24 * 3600_000);
  }
  const ishaEnd = midnight ?? (isha ? new Date(isha.getTime() + 5 * 3600_000) : new Date(base));

  const windows: PrayerWindow[] = [];
  if (fajr && sunrise) windows.push({ name: 'Fajr', time: t.Fajr, start: fajr, end: sunrise });
  if (dhuhr && asr) windows.push({ name: 'Dhuhr', time: t.Dhuhr, start: dhuhr, end: asr });
  if (asr && maghrib) windows.push({ name: 'Asr', time: t.Asr, start: asr, end: maghrib });
  if (maghrib && isha) windows.push({ name: 'Maghrib', time: t.Maghrib, start: maghrib, end: isha });
  if (isha) windows.push({ name: 'Isha', time: t.Isha, start: isha, end: ishaEnd });
  return windows;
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
