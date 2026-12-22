// Covers the JS half of the reminder chain: what gets handed down to native,
// and — critically — what must NOT be handed down when we are offline.

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {
    SalahAlarmModule: {
      setSalahSchedule: jest.fn(async () => ({
        armed: true, name: 'Fajr', timeMs: 1, exact: true, reason: 'armed_exact',
      })),
      setRemindersEnabled: jest.fn(async () => ({
        armed: false, name: null, timeMs: 0, exact: false, reason: 'disabled',
      })),
      refreshReminders: jest.fn(async () => ({
        armed: true, name: 'Fajr', timeMs: 1, exact: true, reason: 'armed_exact',
      })),
    },
  },
}));

// The iOS path pulls in expo-notifications, which cannot load against the
// stubbed react-native above. These tests run as Android.
jest.mock('../lib/ios-reminders', () => ({
  cancelIosPrayerNotifications: jest.fn(async () => {}),
  scheduleIosPrayerNotifications: jest.fn(async () => 0),
}));
// iOS AlarmKit bridge: loads `expo`, which can't run against the stubbed react-native.
jest.mock('../lib/ios-alarms', () => ({
  IOS_ALARM_DAYS: 14,
  IOS_ALARM_MAX: 120,
  iosAlarmsSupported: jest.fn(() => false),
  ensureIosAlarmAuth: jest.fn(async () => false),
  setIosAlarms: jest.fn(async () => 0),
  testIosAlarm: jest.fn(async () => false),
  openIosAlarmSettings: jest.fn(async () => false),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import { syncSalahReminders } from '../lib/salah-reminders';
import {
  calendarKey,
  getPrayerSettings,
  setPrayerCalendar,
  setPrayerLocation,
  setPrayerSettings,
} from '../lib/prayer-storage';
import type { RawTimings } from '../services/prayer-api';

const native = (NativeModules as any).SalahAlarmModule;

const LOC = { latitude: 23.8103, longitude: 90.4125, label: 'Dhaka, BD' };
const SETTINGS = {
  method: 3,
  madhab: 0,
  notificationsEnabled: true,
  mutedPrayers: [] as never[],
  alarms: {},
};

function day(dateISO: string): RawTimings {
  return {
    dateISO,
    gregorianReadable: '',
    hijri: '',
    timezone: 'Asia/Dhaka',
    latitude: LOC.latitude,
    longitude: LOC.longitude,
    locationLabel: LOC.label,
    timings: {
      Fajr: '04:17', Sunrise: '05:36', Dhuhr: '12:02',
      Asr: '15:30', Maghrib: '18:27', Isha: '19:41', Midnight: '00:01',
    },
  };
}

/** Days far enough ahead that every prayer is still in the future. */
function futureDays(count: number): RawTimings[] {
  const out: RawTimings[] = [];
  for (let i = 1; i <= count; i += 1) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    out.push(day(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`));
  }
  return out;
}

beforeEach(async () => {
  jest.clearAllMocks();
  // The AsyncStorage mock is in-memory and persists across tests in a file, so
  // a cached calendar would otherwise leak into the offline cases below.
  await AsyncStorage.clear();
  await setPrayerLocation(LOC);
  await setPrayerSettings(SETTINGS as never);
  global.fetch = jest.fn(async () => {
    throw new Error('offline');
  }) as never;
});

describe('syncSalahReminders', () => {
  it('hands native an ascending schedule built from the cached calendar', async () => {
    await setPrayerCalendar({
      key: calendarKey(LOC, SETTINGS),
      days: futureDays(30),
    });

    await syncSalahReminders(SETTINGS as never);

    expect(native.setSalahSchedule).toHaveBeenCalledTimes(1);
    const [scheduleJson, bodiesJson, labelsJson] = native.setSalahSchedule.mock.calls[0];
    const items = JSON.parse(scheduleJson);

    expect(items.length).toBeGreaterThan(100); // 5 prayers x 30 days
    for (let i = 1; i < items.length; i += 1) {
      expect(items[i].t).toBeGreaterThan(items[i - 1].t);
    }
    // Every prayer needs body copy, or the notification falls back to a stub.
    const bodies = JSON.parse(bodiesJson);
    for (const p of ['Tahajjud', 'Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']) {
      expect(typeof bodies[p]).toBe('string');
    }
    // The alarm screen's words, so it is never stuck in English.
    const labels = JSON.parse(labelsJson);
    expect(labels.names.Tahajjud).toBe('Tahajjud');
    expect(labels.dismiss).toBe('Dismiss');
    expect(labels.title).toContain('{name}');
  });

  it('hands native Bangla copy when the app is in Bangla', async () => {
    await AsyncStorage.setItem('@deenquest/language', 'bn');
    await setPrayerCalendar({ key: calendarKey(LOC, SETTINGS), days: futureDays(3) });

    await syncSalahReminders(SETTINGS as never);

    const labels = JSON.parse(native.setSalahSchedule.mock.calls[0][2]);
    expect(labels.names.Fajr).toBe('ফজর');
    expect(labels.names.Tahajjud).toBe('তাহাজ্জুদ');
  });

  it('arms Tahajjud alarms even with prayer notifications off', async () => {
    const settings = {
      ...SETTINGS,
      notificationsEnabled: false,
      alarms: { Tahajjud: [{ anchor: 'end', minutes: 60 }] },
    };
    await setPrayerCalendar({ key: calendarKey(LOC, settings), days: futureDays(3) });

    await syncSalahReminders(settings as never);

    expect(native.setRemindersEnabled).toHaveBeenCalledWith(true);
    const items = JSON.parse(native.setSalahSchedule.mock.calls[0][0]);
    expect(items).toHaveLength(3);
    expect(items.every((i: { n: string; k: string }) => i.n === 'Tahajjud' && i.k === 'ring')).toBe(true);
  });

  it('does NOT overwrite native\'s schedule when offline with a cold cache', async () => {
    // No cached calendar and fetch fails. Pushing the resulting empty list
    // would end the reminder chain exactly when we cannot rebuild it.
    await syncSalahReminders(SETTINGS as never);

    expect(native.setSalahSchedule).not.toHaveBeenCalled();
    expect(native.refreshReminders).toHaveBeenCalledTimes(1);
  });

  it('ignores a cached calendar belonging to different settings', async () => {
    // Cache from another location must not be used to arm alarms here.
    await setPrayerCalendar({
      key: calendarKey({ ...LOC, latitude: 38.72, longitude: -9.13 }, SETTINGS),
      days: futureDays(30),
    });

    await syncSalahReminders(SETTINGS as never);

    expect(native.setSalahSchedule).not.toHaveBeenCalled();
    expect(native.refreshReminders).toHaveBeenCalledTimes(1);
  });

  it('disables reminders instead of scheduling when the master switch is off', async () => {
    await setPrayerCalendar({ key: calendarKey(LOC, SETTINGS), days: futureDays(30) });

    await syncSalahReminders({ ...SETTINGS, notificationsEnabled: false } as never);

    expect(native.setRemindersEnabled).toHaveBeenCalledWith(false);
    expect(native.setSalahSchedule).not.toHaveBeenCalled();
  });
});

describe('calendarKey', () => {
  it('changes when location, method or madhab changes', () => {
    const base = calendarKey(LOC, SETTINGS);
    expect(calendarKey({ ...LOC, latitude: 38.72 }, SETTINGS)).not.toBe(base);
    expect(calendarKey(LOC, { ...SETTINGS, method: 2 })).not.toBe(base);
    expect(calendarKey(LOC, { ...SETTINGS, madhab: 1 })).not.toBe(base);
  });

  it('is stable under GPS jitter below ~1km', () => {
    const base = calendarKey(LOC, SETTINGS);
    expect(calendarKey({ ...LOC, latitude: LOC.latitude + 0.0004 }, SETTINGS)).toBe(base);
  });
});

describe('stored alarms', () => {
  const SETTINGS_KEY = '@deenquest/prayer_settings';

  const writeRaw = (alarms: unknown) =>
    AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...SETTINGS, alarms }));

  it('carries an old bare-number alarm over as start-anchored', async () => {
    // The build before placements stored "minutes after the prayer's start".
    await writeRaw({ Asr: 40 });
    const { alarms } = await getPrayerSettings();
    expect(alarms.Asr).toEqual([{ anchor: 'start', minutes: 40 }]);
  });

  it('carries a single-alarm object over as a one-item list', async () => {
    // The build before multiple alarms stored one {anchor, minutes} per prayer.
    await writeRaw({ Isha: { anchor: 'last', minutes: 15 } });
    const { alarms } = await getPrayerSettings();
    expect(alarms.Isha).toEqual([{ anchor: 'last', minutes: 15 }]);
  });

  it('keeps several alarms per prayer, and Tahajjud, dropping duplicates', async () => {
    await writeRaw({
      Fajr: [
        { anchor: 'start', minutes: 0 },
        { anchor: 'end', minutes: 15 },
        { anchor: 'start', minutes: 0 },
      ],
      Tahajjud: [{ anchor: 'end', minutes: 60 }],
      Dhuhr: [],
    });
    const { alarms } = await getPrayerSettings();
    expect(alarms).toEqual({
      Fajr: [{ anchor: 'start', minutes: 0 }, { anchor: 'end', minutes: 15 }],
      Tahajjud: [{ anchor: 'end', minutes: 60 }],
    });
  });

  it('drops entries it cannot make sense of rather than arming at NaN', async () => {
    await writeRaw({
      Fajr: { anchor: 'sideways', minutes: 15 },
      Dhuhr: { anchor: 'end' },
      Asr: 'soon',
      Maghrib: null,
      NotAPrayer: { anchor: 'start', minutes: 15 },
    });
    expect((await getPrayerSettings()).alarms).toEqual({});
  });
});
