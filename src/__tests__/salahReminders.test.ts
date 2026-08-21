import { buildInstants } from '../lib/salah-reminders';
import type { PrayerName } from '../services/prayer-api';

/** Notification-only settings, which is what most of these cases exercise. */
function notif(muted: PrayerName[] = [], alarms = {}) {
  return { notificationsEnabled: true, mutedPrayers: muted, alarms };
}
import type { RawTimings } from '../services/prayer-api';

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
    // 20 minutes after Asr starts (16:32) -> 16:52.
    const instants = buildInstants(DAYS, notif([], { Asr: 20 }), at('2026-08-21', '16:00'));
    const ring = instants.find((i) => i.k === 'ring');
    expect(ring?.n).toBe('Asr');
    expect(ring?.t).toBe(at('2026-08-21', '16:52').getTime());
  });

  it('re-applies the offset to each day, so alarms follow the prayer', () => {
    const shifting = [
      day('2026-08-21', { Asr: '16:32 (+06)' }),
      day('2026-08-22', { Asr: '16:20 (+06)' }),
    ];
    const rings = buildInstants(shifting, notif([], { Asr: 15 }), at('2026-08-21', '00:01'))
      .filter((i) => i.k === 'ring');
    expect(rings[0].t).toBe(at('2026-08-21', '16:47').getTime());
    expect(rings[1].t).toBe(at('2026-08-22', '16:35').getTime());
  });

  it('still schedules user alarms when prayer notifications are off', () => {
    const instants = buildInstants(
      DAYS,
      { notificationsEnabled: false, mutedPrayers: [], alarms: { Fajr: 10 } },
      at('2026-08-21', '00:01'),
    );
    expect(instants.every((i) => i.k === 'ring')).toBe(true);
    expect(instants[0].n).toBe('Fajr');
    expect(instants[0].t).toBe(at('2026-08-21', '04:35').getTime());
  });

  it('a muted prayer can still carry an alarm the user deliberately set', () => {
    const instants = buildInstants(DAYS, notif(['Asr'], { Asr: 30 }), at('2026-08-21', '16:00'));
    expect(instants.some((i) => i.n === 'Asr' && i.k === 'notify')).toBe(false);
    expect(instants.some((i) => i.n === 'Asr' && i.k === 'ring')).toBe(true);
  });
});
