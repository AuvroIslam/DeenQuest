// ── Widget data ──────────────────────────────────────────────────────
// Pure transform from cached timings -> the small data object the two
// home-screen widgets render. Runs in the headless widget task too, so it
// must not touch React/theme/navigation.

import {
  buildPrayerWindows,
  formatRemaining,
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
  nextName: string;
  nextTime12: string;
  remaining: string; // "1h 23m" / "now"
  prayers: WidgetPrayer[];
}

export const EMPTY_WIDGET_DATA: WidgetData = {
  hasData: false,
  locationLabel: 'Open DeenQuest',
  hijri: '',
  nextName: '—',
  nextTime12: 'Set your location',
  remaining: '',
  prayers: [],
};

export function computeWidgetData(raw: RawTimings | null, now: Date = new Date()): WidgetData {
  if (!raw) return EMPTY_WIDGET_DATA;
  const windows = buildPrayerWindows(raw);
  if (windows.length === 0) return EMPTY_WIDGET_DATA;

  const next = getNextPrayer(windows, now);
  const active = getActivePrayer(windows, now);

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
    nextName: next ? next.name : '—',
    nextTime12: next ? to12h(next.time) : '',
    remaining: next ? formatRemaining(next.start.getTime() - now.getTime()) : '',
    prayers,
  };
}
