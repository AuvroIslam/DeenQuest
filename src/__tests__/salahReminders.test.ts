import type { PrayerAlarm } from '../lib/prayer-storage';
import {
  alarmEndFor, alarmOptionsFor, buildInstants, resolveAlarmTime,
} from '../lib/salah-reminders';
import { buildPrayerWindows } from '../services/prayer-api';
import type { PrayerName, RawTimings } from '../services/prayer-api';

/** The four placements the picker offers, plus Isha's fifth. */
const START_15: PrayerAlarm = { anchor: 'start', minutes: 15 };
const START_30: PrayerAlarm = { anchor: 'start', minutes: 30 };
const END_30: PrayerAlarm = { anchor: 'end', minutes: 30 };
const END_15: PrayerAlarm = { anchor: 'end', minutes: 15 };
const LAST_15: PrayerAlarm = { anchor: 'last', minutes: 15 };

/** Notification-only settings, which is what most of these cases exercise. */
function notif(muted: PrayerName[] = [], alarms: Partial<Record<PrayerName, PrayerAlarm>> = {}) {
  return { notificationsEnabled: true, mutedPrayers: muted, alarms };
}

/** A day of timings shaped like Aladhan's, with the "(+06)" suffix it sends. */
function day(dateISO: string, times: Partial<Record<string, string>> = {}): RawTimings {
  return {
    dateISO,
    gregorianReadable: '',
    hijri: '',
    timezone: 'Asia/Dhaka',
    latitude: 23.81,
    longitude: 90.41,
    locationLabel: 'Dhaka',
    timings: {
      Fajr: '04:25 (+06)',
      Sunrise: '05:45 (+06)',
      Dhuhr: '12:10 (+06)',
      Asr: '16:32 (+06)',
      Maghrib: '18:34 (+06)',
      Isha: '19:58 (+06)',
      Midnight: '00:00 (+06)',
      ...times,
    },
  };
}

const DAYS = [day('2026-08-21'), day('2026-08-22'), day('2026-08-23')];

/** Local-time Date, so the test matches how the app builds prayer instants. */
function at(dateISO: string, hhmm: string): Date {
  return new Date(`${dateISO}T${hhmm}:00`);
}

describe('buildInstants', () => {
  it('picks the next prayer from mid-morning, skipping ones already passed', () => {
    const now = at('2026-08-21', '10:30');
    const instants = buildInstants(DAYS, notif(), now);

    expect(instants[0].n).toBe('Dhuhr');
    expect(instants[0].t).toBe(at('2026-08-21', '12:10').getTime());
    // Fajr at 04:25 is behind us and must not be scheduled.
    expect(instants.some((i) => i.t <= now.getTime())).toBe(false);
  });

  it('rolls to tomorrow\'s Fajr once Isha has passed', () => {
    const instants = buildInstants(DAYS, notif(), at('2026-08-21', '21:00'));
    expect(instants[0].n).toBe('Fajr');
    expect(instants[0].t).toBe(at('2026-08-22', '04:25').getTime());
  });

  it('crosses midnight correctly', () => {
    // 00:30 — after Isha but before the same calendar day's Fajr.
    const instants = buildInstants(DAYS, notif(), at('2026-08-22', '00:30'));
    expect(instants[0].n).toBe('Fajr');
    expect(instants[0].t).toBe(at('2026-08-22', '04:25').getTime());
  });

  it('drops muted prayers entirely', () => {
    const instants = buildInstants(DAYS, notif(['Fajr', 'Asr']), at('2026-08-21', '00:01'));
    expect(instants.some((i) => i.n === 'Fajr')).toBe(false);
    expect(instants.some((i) => i.n === 'Asr')).toBe(false);
    expect(instants[0].n).toBe('Dhuhr');
  });

  it('returns a strictly ascending list', () => {
    const instants = buildInstants(DAYS, notif(), at('2026-08-21', '00:01'));
    for (let i = 1; i < instants.length; i += 1) {
      expect(instants[i].t).toBeGreaterThan(instants[i - 1].t);
    }
  });

  it('covers every non-muted prayer across every cached day', () => {
    const instants = buildInstants(DAYS, notif(), at('2026-08-21', '00:01'));
    expect(instants).toHaveLength(15); // 5 prayers x 3 days
  });

  it('skips a day whose prayer times are missing rather than guessing', () => {
    const broken = day('2026-08-22', { Dhuhr: '', Asr: 'not-a-time' });
    const instants = buildInstants([broken], notif(), at('2026-08-22', '00:01'));
    expect(instants.map((i) => i.n)).toEqual(['Fajr', 'Maghrib', 'Isha']);
  });

  it('is empty when the schedule is exhausted, never stale', () => {
    const instants = buildInstants(DAYS, notif(), at('2026-09-01', '00:01'));
    expect(instants).toEqual([]);
  });

  it('is deterministic — repeated calls produce an identical schedule', () => {
    const now = at('2026-08-21', '10:30');
    expect(buildInstants(DAYS, notif(), now)).toEqual(buildInstants(DAYS, notif(), now));
  });

  it('marks prayer-time entries as notify, never as a ring', () => {
    const instants = buildInstants(DAYS, notif(), at('2026-08-21', '00:01'));
    expect(instants.every((i) => i.k === 'notify')).toBe(true);
  });

  it('adds a ring for an alarm the user set, offset from that prayer', () => {
    // 15 minutes after Asr starts (16:32) -> 16:47.
    const instants = buildInstants(DAYS, notif([], { Asr: START_15 }), at('2026-08-21', '16:00'));
    const ring = instants.find((i) => i.k === 'ring');
    expect(ring?.n).toBe('Asr');
    expect(ring?.t).toBe(at('2026-08-21', '16:47').getTime());
  });

  it('re-applies the offset to each day, so alarms follow the prayer', () => {
    const shifting = [
      day('2026-08-21', { Asr: '16:32 (+06)' }),
      day('2026-08-22', { Asr: '16:20 (+06)' }),
    ];
    const rings = buildInstants(shifting, notif([], { Asr: START_15 }), at('2026-08-21', '00:01'))
      .filter((i) => i.k === 'ring');
    expect(rings[0].t).toBe(at('2026-08-21', '16:47').getTime());
    expect(rings[1].t).toBe(at('2026-08-22', '16:35').getTime());
  });

  it('still schedules user alarms when prayer notifications are off', () => {
    const instants = buildInstants(
      DAYS,
      { notificationsEnabled: false, mutedPrayers: [], alarms: { Fajr: START_15 } },
      at('2026-08-21', '00:01'),
    );
    expect(instants.every((i) => i.k === 'ring')).toBe(true);
    expect(instants[0].n).toBe('Fajr');
    expect(instants[0].t).toBe(at('2026-08-21', '04:40').getTime());
  });

  it('a muted prayer can still carry an alarm the user deliberately set', () => {
    const instants = buildInstants(DAYS, notif(['Asr'], { Asr: START_30 }), at('2026-08-21', '16:00'));
    expect(instants.some((i) => i.n === 'Asr' && i.k === 'notify')).toBe(false);
    expect(instants.some((i) => i.n === 'Asr' && i.k === 'ring')).toBe(true);
  });

  it('keeps the ring when an alarm lands exactly on the prayer time', () => {
    // Only one alarm can be armed for a given instant, and it should be the
    // loud one. minutes:0 is not offered in the UI but is storable.
    const instants = buildInstants(
      DAYS,
      notif([], { Fajr: { anchor: 'start', minutes: 0 } }),
      at('2026-08-21', '00:01'),
    );
    const atFajr = instants.filter((i) => i.t === at('2026-08-21', '04:25').getTime());
    expect(atFajr).toHaveLength(1);
    expect(atFajr[0].k).toBe('ring');
  });
});

// ── Where each anchor puts the alarm ─────────────────────────────────
// The fixture day: Asr 16:32, Maghrib 18:34 (so Asr's usable end is 18:19,
// where the sunset makruh opens), Isha 19:58, Islamic midnight 00:00, and the
// Isha window's true end is the next Fajr at 04:25.

describe('alarm anchors', () => {
  const ringFor = (name: PrayerName, alarm: PrayerAlarm) =>
    buildInstants([DAYS[0]], notif([], { [name]: alarm }), at('2026-08-21', '00:01'))
      .find((i) => i.k === 'ring');

  it('counts a start-anchored alarm forward from the prayer', () => {
    expect(ringFor('Asr', START_30)?.t).toBe(at('2026-08-21', '17:02').getTime());
  });

  it('stops Asr at the sunset makruh, not at Maghrib', () => {
    // 18:34 Maghrib − 15 makruh = 18:19 usable end, − 30 = 17:49.
    expect(ringFor('Asr', END_30)?.t).toBe(at('2026-08-21', '17:49').getTime());
    expect(ringFor('Asr', END_15)?.t).toBe(at('2026-08-21', '18:04').getTime());
  });

  it('ends Isha at Islamic midnight, the preferred deadline', () => {
    expect(ringFor('Isha', END_30)?.t).toBe(at('2026-08-21', '23:30').getTime());
    expect(ringFor('Isha', END_15)?.t).toBe(at('2026-08-21', '23:45').getTime());
  });

  it('gives Isha a last-chance stop counted back from Fajr', () => {
    expect(ringFor('Isha', LAST_15)?.t).toBe(at('2026-08-22', '04:10').getTime());
  });

  it('offers the last-chance stop to Isha alone', () => {
    expect(alarmOptionsFor('Isha')).toHaveLength(5);
    for (const name of ['Fajr', 'Dhuhr', 'Asr', 'Maghrib'] as PrayerName[]) {
      expect(alarmOptionsFor(name)).toHaveLength(4);
      expect(alarmOptionsFor(name).some((o) => o.anchor === 'last')).toBe(false);
    }
  });

  it('every stop lands inside the usable window', () => {
    const [w] = buildPrayerWindows(DAYS[0]).filter((x) => x.name === 'Asr');
    for (const option of alarmOptionsFor('Asr')) {
      const { at: t } = resolveAlarmTime(w, option);
      expect(t).toBeGreaterThan(w.start.getTime());
      expect(t).toBeLessThan(alarmEndFor(w).getTime());
    }
  });

  it('falls back to mid-window when the window is shorter than the offset', () => {
    // A 20-minute Fajr window cannot hold a 30-minute lead either way round.
    const short = day('2026-08-21', { Fajr: '05:00 (+06)', Sunrise: '05:20 (+06)' });
    const [w] = buildPrayerWindows(short).filter((x) => x.name === 'Fajr');

    for (const option of [START_30, END_30]) {
      const { at: t, clamped } = resolveAlarmTime(w, option);
      expect(clamped).toBe(true);
      expect(t).toBe(at('2026-08-21', '05:10').getTime());
    }
  });

  it('tracks a moving end, not just a moving start', () => {
    const shifting = [
      day('2026-08-21', { Asr: '16:32 (+06)', Maghrib: '18:34 (+06)' }),
      day('2026-08-22', { Asr: '16:32 (+06)', Maghrib: '18:20 (+06)' }),
    ];
    const rings = buildInstants(shifting, notif([], { Asr: END_30 }), at('2026-08-21', '00:01'))
      .filter((i) => i.k === 'ring');
    expect(rings[0].t).toBe(at('2026-08-21', '17:49').getTime()); // 18:34 − 15 − 30
    expect(rings[1].t).toBe(at('2026-08-22', '17:35').getTime()); // 18:20 − 15 − 30
  });
});
