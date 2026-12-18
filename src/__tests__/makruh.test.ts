import {
  buildPrayerWindows,
  currentMakruh,
  makruhForPrayer,
  type RawTimings,
} from '../services/prayer-api';
import { computeWidgetData } from '../widgets/widgetData';

/** Dhaka, 21 Aug 2026 — the same numbers the app showed on device. */
const RAW: RawTimings = {
  dateISO: '2026-08-21',
  gregorianReadable: '21 Aug 2026',
  hijri: '8 Rabi al-awwal 1448',
  timezone: 'Asia/Dhaka',
  latitude: 23.81,
  longitude: 90.41,
  locationLabel: 'Dhaka, BD',
  timings: {
    Fajr: '04:17', Sunrise: '05:36', Dhuhr: '12:02',
    Asr: '15:30', Maghrib: '18:27', Isha: '19:41', Midnight: '00:01',
  },
};

const windows = buildPrayerWindows(RAW);
const at = (hhmm: string) => new Date(`2026-08-21T${hhmm}:00`);

describe('makruh (discouraged) windows', () => {
  it('runs from sunrise for 15 minutes, on the Fajr row', () => {
    const m = makruhForPrayer(windows, 'Fajr');
    expect(m?.start).toEqual(at('05:36')); // Fajr's window ends at sunrise
    expect(m?.end).toEqual(at('05:51'));
    expect(m?.reason).toBe('sunrise');
  });

  it('runs for 10 minutes before Dhuhr, on the Dhuhr row', () => {
    const m = makruhForPrayer(windows, 'Dhuhr');
    expect(m?.start).toEqual(at('11:52'));
    expect(m?.end).toEqual(at('12:02'));
    expect(m?.reason).toBe('midday sun');
  });

  it('runs for the 15 minutes before Maghrib, on the Asr row', () => {
    const m = makruhForPrayer(windows, 'Asr');
    expect(m?.start).toEqual(at('18:12'));
    expect(m?.end).toEqual(at('18:27')); // the makruh ends at Maghrib
    expect(m?.reason).toBe('sunset');
  });

  it('attaches nothing to Maghrib or Isha', () => {
    expect(makruhForPrayer(windows, 'Maghrib')).toBeNull();
    expect(makruhForPrayer(windows, 'Isha')).toBeNull();
  });

  it('reports the window the user is currently inside', () => {
    expect(currentMakruh(windows, at('05:40'))?.reason).toBe('sunrise');
    expect(currentMakruh(windows, at('11:55'))?.reason).toBe('midday sun');
    expect(currentMakruh(windows, at('18:20'))?.reason).toBe('sunset');
  });

  it('reports nothing when prayer is permitted', () => {
    expect(currentMakruh(windows, at('10:00'))).toBeNull();
    expect(currentMakruh(windows, at('16:00'))).toBeNull();
    expect(currentMakruh(windows, at('20:00'))).toBeNull();
  });

  it('treats the boundaries as half-open, so the window ends cleanly', () => {
    // Sunrise itself is discouraged; the moment it lifts is not.
    expect(currentMakruh(windows, at('05:36'))?.reason).toBe('sunrise');
    expect(currentMakruh(windows, at('05:51'))).toBeNull();
    // Dhuhr's own start time is prayable.
    expect(currentMakruh(windows, at('12:02'))).toBeNull();
  });
});

describe('widget makruh signal', () => {
  it('names the window and its times before it arrives', () => {
    // 16:00 — after the midday one, before sunset's 18:12.
    expect(computeWidgetData(RAW, at('16:00')).makruhLabel)
      .toBe('No prayer 6:12 PM – 6:27 PM · sunset');
    expect(computeWidgetData(RAW, at('16:00')).makruhIsNow).toBe(false);
  });

  it('switches to a live warning once inside the window', () => {
    const d = computeWidgetData(RAW, at('18:20'));
    expect(d.makruhLabel).toBe('No prayer now · until 6:27 PM');
    expect(d.makruhIsNow).toBe(true);
  });

  it('advances to the next window as each one passes', () => {
    expect(computeWidgetData(RAW, at('04:30')).makruhLabel).toContain('sunrise');
    expect(computeWidgetData(RAW, at('09:00')).makruhLabel).toContain('midday sun');
    expect(computeWidgetData(RAW, at('13:00')).makruhLabel).toContain('sunset');
  });

  it('is empty once the last window of the day has passed', () => {
    expect(computeWidgetData(RAW, at('20:00')).makruhLabel).toBe('');
    expect(computeWidgetData(RAW, at('20:00')).makruhIsNow).toBe(false);
  });

  it('stays empty when there is no cached data at all', () => {
    expect(computeWidgetData(null).makruhLabel).toBe('');
  });
});

describe('widget shows absolute times, never a stale countdown', () => {
  it('leads with when the current window ends', () => {
    // 16:00 is inside Asr (15:30 - 18:12, where the sunset makruh begins).
    const d = computeWidgetData(RAW, at('16:00'));
    expect(d.activeName).toBe('Asr');
    expect(d.activeEnds12).toBe('6:12 PM'); // where the sunset makruh begins
  });

  it('falls back to the next prayer in the gaps between windows', () => {
    // 05:40 is after Fajr's window closed at sunrise and before Dhuhr.
    const d = computeWidgetData(RAW, at('05:40'));
    expect(d.activeName).toBe('');
    expect(d.nextName).toBe('Dhuhr');
    expect(d.nextTime12).toBe('12:02 PM');
  });

  it('exposes no countdown field that could go stale', () => {
    expect('remaining' in computeWidgetData(RAW, at('16:00'))).toBe(false);
  });
});
