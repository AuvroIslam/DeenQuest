// The "moved from Thakurgaon to Khulna and the times did not follow" bug:
// the prayer location used to be captured once and never looked at again.

const mockLocation = {
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  hasServicesEnabledAsync: jest.fn(async () => true),
  getLastKnownPositionAsync: jest.fn(async () => null as unknown),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: KHULNA })),
  reverseGeocodeAsync: jest.fn(async () => [{ city: 'Khulna', isoCountryCode: 'BD' }]),
  Accuracy: { Low: 2, Balanced: 3 },
};
jest.mock('expo-location', () => mockLocation);

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PrayerLocation } from '../lib/prayer-storage';

const THAKURGAON = { latitude: 26.0337, longitude: 88.4617 };
const KHULNA = { latitude: 22.8456, longitude: 89.5403 };

/** Fresh modules per test: followDeviceLocation throttles with module state. */
function load() {
  let mods!: {
    location: typeof import('../lib/location');
    storage: typeof import('../lib/prayer-storage');
    service: typeof import('../lib/prayer-service');
  };
  jest.isolateModules(() => {
    mods = {
      location: require('../lib/location'),
      storage: require('../lib/prayer-storage'),
      service: require('../lib/prayer-service'),
    };
  });
  return mods;
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  mockLocation.getForegroundPermissionsAsync.mockImplementation(async () => ({ status: 'granted' }));
  mockLocation.getLastKnownPositionAsync.mockImplementation(async () => null);
  mockLocation.getCurrentPositionAsync.mockImplementation(async () => ({ coords: KHULNA }));
});

async function saveLocation(loc: PrayerLocation) {
  await AsyncStorage.setItem('@deenquest/prayer_location', JSON.stringify(loc));
}

describe('followDeviceLocation', () => {
  it('moves a "use my location" setup to the new city', async () => {
    const { location, storage } = load();
    await saveLocation({ ...THAKURGAON, label: 'Thakurgaon, BD', source: 'gps' });

    const moved = await location.followDeviceLocation();

    expect(moved?.label).toBe('Khulna, BD');
    const saved = await storage.getPrayerLocation();
    // Saved at city level (2 decimals), as the privacy policy promises.
    expect(saved).toMatchObject({ latitude: 22.85, longitude: 89.54, label: 'Khulna, BD', source: 'gps' });
  });

  it('treats a location saved by an older build as following the phone', async () => {
    const { location } = load();
    await saveLocation({ ...THAKURGAON, label: 'Thakurgaon, BD' });
    expect(await location.followDeviceLocation()).not.toBeNull();
  });

  it('never replaces a city the user typed in', async () => {
    const { location, storage } = load();
    await saveLocation({ ...THAKURGAON, label: 'Thakurgaon, BD', source: 'city' });

    expect(await location.followDeviceLocation()).toBeNull();
    expect((await storage.getPrayerLocation())?.label).toBe('Thakurgaon, BD');
    expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('ignores small moves — the same city should not keep relabelling', async () => {
    const { location } = load();
    // ~5 km across Khulna.
    await saveLocation({ latitude: 22.80, longitude: 89.55, label: 'Khulna, BD', source: 'gps' });
    expect(await location.followDeviceLocation()).toBeNull();
  });

  it('never prompts: without permission it leaves the location alone', async () => {
    mockLocation.getForegroundPermissionsAsync.mockImplementation(async () => ({ status: 'denied' }));
    const { location } = load();
    await saveLocation({ ...THAKURGAON, label: 'Thakurgaon, BD', source: 'gps' });

    expect(await location.followDeviceLocation()).toBeNull();
    expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('prefers a recent last-known fix over waking the GPS', async () => {
    mockLocation.getLastKnownPositionAsync.mockImplementation(async () => ({ coords: KHULNA }));
    const { location } = load();
    await saveLocation({ ...THAKURGAON, label: 'Thakurgaon, BD', source: 'gps' });

    expect(await location.followDeviceLocation()).not.toBeNull();
    expect(mockLocation.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('tells screens that are already showing the old city', async () => {
    const { location, storage } = load();
    await saveLocation({ ...THAKURGAON, label: 'Thakurgaon, BD', source: 'gps' });
    const heard: string[] = [];
    storage.onPrayerLocationChange((loc) => heard.push(loc.label));

    await location.followDeviceLocation();
    expect(heard).toEqual(['Khulna, BD']);
  });
});

describe('getTodayTimings', () => {
  it('does not serve today\'s cache when it belongs to another place', async () => {
    const { service } = load();
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    await AsyncStorage.setItem('@deenquest/prayer_cache', JSON.stringify({
      dateISO: iso, ...THAKURGAON, locationLabel: 'Thakurgaon, BD',
      gregorianReadable: '', hijri: '', timezone: 'Asia/Dhaka', timings: { Fajr: '04:50' },
    }));
    await saveLocation({ ...KHULNA, label: 'Khulna, BD', source: 'gps' });
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ code: 200, data: { timings: { Fajr: '04:46' }, date: {}, meta: {} } }),
    })) as never;

    const raw = await service.getTodayTimings();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(raw?.locationLabel).toBe('Khulna, BD');
    expect(raw?.timings.Fajr).toBe('04:46');
  });
});
