// ── Widget data ──────────────────────────────────────────────────────
// Pure transform from cached timings -> the small data object the two
// home-screen widgets render. Runs in the headless widget task too, so it
// must not touch React/theme/navigation.

import {
  buildPrayerWindows,
  currentMakruh,
  upcomingMakruh,
  getActivePrayer,
  getNextPrayer,
  RawTimings,
  to12h,
} from '../services/prayer-api';

export interface WidgetPrayer {
  name: string;
  time12: string; // "5:12 AM"
  isNext: boolean;
  isActive: boolean;
}

export interface WidgetData {
  hasData: boolean;
  locationLabel: string;
  hijri: string;
  /**
   * The prayer whose window we are inside, and when that window closes.
   *
   * An absolute end time is deliberate: a widget only refreshes every ~30
   * minutes, so a live countdown would spend most of its life lying. "ends
   * 6:27 PM" is still true whenever the user happens to glance at it.
   */
  activeName: string;
  activeEnds12: string;
  /** Used in the gaps between windows, where there is no current prayer. */
  nextName: string;
  nextTime12: string;
  prayers: WidgetPrayer[];
  /**
   * The discouraged (makruh) period the user is in, or the next one still to
   * come today — "No prayer 6:12 – 6:27 PM · sunset". Shown ahead of time, not
   * just once it is too late. Empty after the day's last one, and the row is
   * then not drawn at all.
   */
  makruhLabel: string;
  /** True while inside the window, so the widget can colour it as a warning. */
  makruhIsNow: boolean;
}

export const EMPTY_WIDGET_DATA: WidgetData = {
  hasData: false,
  locationLabel: 'Open DeenQuest',
  hijri: '',
  activeName: '',
  activeEnds12: '',
  nextName: '—',
  nextTime12: 'Set your location',
  prayers: [],
  makruhLabel: '',
  makruhIsNow: false,
};

/** "HH:MM" from a Date, so the shared to12h formatter can be reused. */
function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function computeWidgetData(raw: RawTimings | null, now: Date = new Date()): WidgetData {
  if (!raw) return EMPTY_WIDGET_DATA;
  const windows = buildPrayerWindows(raw);
  if (windows.length === 0) return EMPTY_WIDGET_DATA;

  const next = getNextPrayer(windows, now);
  const active = getActivePrayer(windows, now);
  const makruhNow = currentMakruh(windows, now);
  const makruh = makruhNow ?? upcomingMakruh(windows, now);

  const prayers: WidgetPrayer[] = windows.map((w) => ({
    name: w.name,
    time12: to12h(w.time),
    isNext: !!next && next.name === w.name,
    isActive: !!active && active.name === w.name,
  }));

  return {
    hasData: true,
    locationLabel: raw.locationLabel || 'My location',
    hijri: raw.hijri,
    activeName: active ? active.name : '',
    activeEnds12: active ? to12h(hhmm(active.end)) : '',
    nextName: next ? next.name : '—',
    nextTime12: next ? to12h(next.time) : '',
    prayers,
    makruhLabel: makruh
      ? makruhNow
        ? `No prayer now · until ${to12h(hhmm(makruh.end))}`
        : `No prayer ${to12h(hhmm(makruh.start))} – ${to12h(hhmm(makruh.end))} · ${makruh.reason}`
      : '',
    makruhIsNow: !!makruhNow,
  };
}
