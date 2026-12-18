import type { AlarmMap, PrayerAlarm } from '../lib/prayer-storage';
import {
  alarmEndFor, alarmTicksFor, alarmTimesFor, buildInstants, describeAlarm,
  nearestTick, resolveAlarmTime,
} from '../lib/salah-reminders';
import { formatDuration } from '../lib/i18n';
import { buildPrayerWindows, makruhForPrayer, tahajjudWindow } from '../services/prayer-api';
import type { AlarmTarget, PrayerName, RawTimings } from '../services/prayer-api';

/** Placements the picker offers (it also has "at start", minutes 0). */
const START_15: PrayerAlarm = { anchor: 'start', minutes: 15 };
const START_30: PrayerAlarm = { anchor: 'start', minutes: 30 };
const END_30: PrayerAlarm = { anchor: 'end', minutes: 30 };
const END_15: PrayerAlarm = { anchor: 'end', minutes: 15 };
const LAST_15: PrayerAlarm = { anchor: 'last', minutes: 15 };

/** Notification-only settings, which is what most of these cases exercise. */
function notif(muted: PrayerName[] = [], alarms: AlarmMap = {}) {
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
    const instants = buildInstants(DAYS, notif([], { Asr: [START_15] }), at('2026-08-21', '16:00'));
    const ring = instants.find((i) => i.k === 'ring');
    expect(ring?.n).toBe('Asr');
    expect(ring?.t).toBe(at('2026-08-21', '16:47').getTime());
  });

  it('re-applies the offset to each day, so alarms follow the prayer', () => {
    const shifting = [
      day('2026-08-21', { Asr: '16:32 (+06)' }),
      day('2026-08-22', { Asr: '16:20 (+06)' }),
    ];
    const rings = buildInstants(shifting, notif([], { Asr: [START_15] }), at('2026-08-21', '00:01'))
      .filter((i) => i.k === 'ring');
    expect(rings[0].t).toBe(at('2026-08-21', '16:47').getTime());
    expect(rings[1].t).toBe(at('2026-08-22', '16:35').getTime());
  });

  it('still schedules user alarms when prayer notifications are off', () => {
    const instants = buildInstants(
      DAYS,
      { notificationsEnabled: false, mutedPrayers: [], alarms: { Fajr: [START_15] } },
      at('2026-08-21', '00:01'),
    );
    expect(instants.every((i) => i.k === 'ring')).toBe(true);
    expect(instants[0].n).toBe('Fajr');
    expect(instants[0].t).toBe(at('2026-08-21', '04:40').getTime());
  });

  it('a muted prayer can still carry an alarm the user deliberately set', () => {
    const instants = buildInstants(DAYS, notif(['Asr'], { Asr: [START_30] }), at('2026-08-21', '16:00'));
    expect(instants.some((i) => i.n === 'Asr' && i.k === 'notify')).toBe(false);
    expect(instants.some((i) => i.n === 'Asr' && i.k === 'ring')).toBe(true);
  });

  it('keeps the ring when an alarm lands exactly on the prayer time', () => {
    // Only one alarm can be armed for a given instant, and it should be the
    // loud one — "when Fajr starts" lands exactly on the notification.
    const instants = buildInstants(
      DAYS,
      notif([], { Fajr: [{ anchor: 'start', minutes: 0 }] }),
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
  const ringFor = (name: AlarmTarget, alarm: PrayerAlarm) =>
    buildInstants([DAYS[0]], notif([], { [name]: [alarm] }), at('2026-08-21', '00:01'))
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

  it('lets only the Isha dial reach past its preferred deadline, to Fajr', () => {
    for (const w of buildPrayerWindows(DAYS[0])) {
      const usesLast = alarmTicksFor(w).some((tk) => tk.alarm.anchor === 'last');
      expect(usesLast).toBe(w.name === 'Isha');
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
    const rings = buildInstants(shifting, notif([], { Asr: [END_30] }), at('2026-08-21', '00:01'))
      .filter((i) => i.k === 'ring');
    expect(rings[0].t).toBe(at('2026-08-21', '17:49').getTime()); // 18:34 − 15 − 30
    expect(rings[1].t).toBe(at('2026-08-22', '17:35').getTime()); // 18:20 − 15 − 30
  });
});

// ── Several alarms for one prayer ────────────────────────────────────

describe('multiple alarms per prayer', () => {
  it('rings every placement that is ticked, in time order', () => {
    const rings = buildInstants(
      [DAYS[0]],
      notif([], { Fajr: [END_15, { anchor: 'start', minutes: 0 }, START_15] }),
      at('2026-08-21', '00:01'),
    ).filter((i) => i.n === 'Fajr' && i.k === 'ring');
    // Fajr 04:25 – sunrise 05:45: start, +15, and 15 before sunrise.
    expect(rings.map((r) => r.t)).toEqual([
      at('2026-08-21', '04:25').getTime(),
      at('2026-08-21', '04:40').getTime(),
      at('2026-08-21', '05:30').getTime(),
    ]);
  });

  it('keeps every alarm across every day', () => {
    const rings = buildInstants(DAYS, notif([], { Asr: [START_15, END_15] }), at('2026-08-21', '00:01'))
      .filter((i) => i.k === 'ring');
    expect(rings).toHaveLength(6);
  });

  it('lists the times a prayer will ring, earliest first and without repeats', () => {
    const [w] = buildPrayerWindows(DAYS[0]).filter((x) => x.name === 'Fajr');
    expect(alarmTimesFor(w, [END_15, START_15, START_15])).toEqual([
      at('2026-08-21', '04:40').getTime(),
      at('2026-08-21', '05:30').getTime(),
    ]);
    expect(alarmTimesFor(w, undefined)).toEqual([]);
  });
});

// ── Asr follows Fajr: the makruh sits after the window ───────────────

describe('Asr window', () => {
  it('ends where the sunset makruh begins, like Fajr ends at sunrise', () => {
    const windows = buildPrayerWindows(DAYS[0]);
    const asr = windows.find((w) => w.name === 'Asr')!;
    const fajr = windows.find((w) => w.name === 'Fajr')!;

    expect(asr.end).toEqual(at('2026-08-21', '18:19')); // Maghrib 18:34 − 15
    expect(makruhForPrayer(windows, 'Asr')?.start).toEqual(asr.end);
    expect(makruhForPrayer(windows, 'Asr')?.end).toEqual(at('2026-08-21', '18:34'));
    // Same shape as Fajr's: the discouraged period starts as the window closes.
    expect(makruhForPrayer(windows, 'Fajr')?.start).toEqual(fajr.end);
  });
});

// ── Tahajjud ─────────────────────────────────────────────────────────
// Fixture night: Maghrib 18:34 → Fajr 04:25 = 9 h 51 min, so the last third
// (197 min) begins at 01:08 and ends at Fajr.

describe('Tahajjud', () => {
  it('is the last third of the night that ends at this day\'s Fajr', () => {
    const w = tahajjudWindow(DAYS[0])!;
    expect(w.start).toEqual(at('2026-08-21', '01:08'));
    expect(w.end).toEqual(at('2026-08-21', '04:25'));
  });

  it('rings when the last third begins, or a lead before Fajr', () => {
    const rings = buildInstants(
      [DAYS[0]],
      notif([], { Tahajjud: [{ anchor: 'start', minutes: 0 }, { anchor: 'end', minutes: 60 }] }),
      at('2026-08-21', '00:01'),
    ).filter((i) => i.n === 'Tahajjud');
    expect(rings.map((r) => r.t)).toEqual([
      at('2026-08-21', '01:08').getTime(),
      at('2026-08-21', '03:25').getTime(),
    ]);
    expect(rings.every((r) => r.k === 'ring')).toBe(true);
  });

  it('never sends a notification of its own', () => {
    const instants = buildInstants(DAYS, notif(), at('2026-08-21', '00:01'));
    expect(instants.some((i) => i.n === 'Tahajjud')).toBe(false);
  });

  it('lets "an hour before Fajr" reach back past a short last third', () => {
    // A summer night: Maghrib 19:30 → Fajr 03:00 is 7 h 30, last third 150 min.
    // Shrink it further so the last third is under an hour: Maghrib 23:00.
    const short = day('2026-06-21', { Maghrib: '23:00 (+06)', Isha: '23:30 (+06)', Fajr: '01:30 (+06)' });
    const w = tahajjudWindow(short)!;
    expect(w.end.getTime() - w.start.getTime()).toBeLessThan(60 * 60_000);
    const { at: t, clamped } = resolveAlarmTime(w, { anchor: 'end', minutes: 60 });
    expect(clamped).toBe(false);
    expect(t).toBe(at('2026-06-21', '00:30').getTime());
  });

  it('has a dial spanning the last third, before Fajr', () => {
    const w = tahajjudWindow(DAYS[0])!;
    const ticks = alarmTicksFor(w);
    expect(ticks[0].at).toBe(w.start.getTime());
    expect(ticks[ticks.length - 1].at).toBe(w.end.getTime() - 5 * 60_000);
  });
});

// ── The alarm dial ───────────────────────────────────────────────────
// Fixture Fajr: 04:25 → sunrise 05:45, an 80-minute window.

describe('alarm dial', () => {
  const fajr = buildPrayerWindows(DAYS[0]).find((w) => w.name === 'Fajr')!;
  const asr = buildPrayerWindows(DAYS[0]).find((w) => w.name === 'Asr')!;

  it('moves in 5-minute steps from the start to just before the end', () => {
    const ticks = alarmTicksFor(fajr);
    expect(ticks[0].at).toBe(at('2026-08-21', '04:25').getTime());
    expect(ticks[ticks.length - 1].at).toBe(at('2026-08-21', '05:40').getTime());
    for (let i = 1; i < ticks.length; i += 1) {
      expect(ticks[i].at - ticks[i - 1].at).toBe(5 * 60_000);
    }
  });

  it('counts the first half from the start and the second half back from the end', () => {
    const ticks = alarmTicksFor(fajr);
    const firstHalf = ticks.filter((tk) => tk.at <= at('2026-08-21', '05:05').getTime());
    const secondHalf = ticks.filter((tk) => tk.at > at('2026-08-21', '05:05').getTime());
    expect(firstHalf.every((tk) => tk.alarm.anchor === 'start')).toBe(true);
    expect(secondHalf.every((tk) => tk.alarm.anchor === 'end')).toBe(true);
  });

  it('never offers a position inside the sunset makruh', () => {
    // Asr 16:32 → 18:19, where the makruh starts.
    const ticks = alarmTicksFor(asr);
    expect(ticks[ticks.length - 1].at).toBeLessThan(asr.end.getTime());
    expect(Math.max(...ticks.map((tk) => tk.at))).toBe(at('2026-08-21', '18:14').getTime());
  });

  it('places every position exactly where the scheduler will ring it', () => {
    for (const w of buildPrayerWindows(DAYS[0])) {
      for (const tk of alarmTicksFor(w)) {
        const { at: t, clamped } = resolveAlarmTime(w, tk.alarm);
        expect(clamped).toBe(false);
        expect(t).toBe(tk.at);
        expect(t).toBeLessThan(w.end.getTime());
        expect(t).toBeGreaterThanOrEqual(w.start.getTime());
      }
    }
  });

  it('has no duplicate positions', () => {
    for (const w of buildPrayerWindows(DAYS[0])) {
      const times = alarmTicksFor(w).map((tk) => tk.at);
      expect(new Set(times).size).toBe(times.length);
    }
  });

  it('reopens an alarm on its own position, or the nearest one for old placements', () => {
    const ticks = alarmTicksFor(fajr);
    expect(ticks[nearestTick(ticks, fajr, END_15)].alarm).toEqual(END_15);
    // Isha's old "before the preferred deadline" alarm is not on Isha's dial,
    // which runs to Fajr — it opens on the step nearest when it rings.
    const isha = buildPrayerWindows(DAYS[0]).find((w) => w.name === 'Isha')!;
    const ishaTicks = alarmTicksFor(isha);
    const i = nearestTick(ishaTicks, isha, END_30);
    expect(Math.abs(ishaTicks[i].at - resolveAlarmTime(isha, END_30).at)).toBeLessThanOrEqual(5 * 60_000);
  });

  it('is empty for a window with no length', () => {
    const broken = day('2026-08-21', { Fajr: '05:00 (+06)', Sunrise: '05:00 (+06)' });
    const w = buildPrayerWindows(broken).find((x) => x.name === 'Fajr')!;
    expect(alarmTicksFor(w)).toEqual([]);
  });

  it('describes positions in words, with long offsets in hours', () => {
    expect(describeAlarm('Fajr', { anchor: 'start', minutes: 0 }).labelKey).toBe('pa.atStart');
    expect(describeAlarm('Asr', END_15)).toEqual({ labelKey: 'pa.beforeEnd', minutes: 15, endKey: 'pa.endAsr' });
    expect(describeAlarm('Tahajjud', { anchor: 'end', minutes: 60 }).labelKey).toBe('pa.beforeFajr');
    expect(describeAlarm('Isha', LAST_15).labelKey).toBe('pa.lastChance');
    expect(formatDuration('en', 45)).toBe('45 min');
    expect(formatDuration('en', 60)).toBe('1 h');
    expect(formatDuration('en', 135)).toBe('2 h 15 min');
    expect(formatDuration('bn', 75)).toBe('1 ঘণ্টা 15 মিনিট');
  });
});
