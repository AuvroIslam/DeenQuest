// ── Widget data ──────────────────────────────────────────────────────
// Pure transform from cached timings -> the small data object the two
// home-screen widgets render. Runs in the headless widget task too, so it
// must not touch React/theme/navigation.

import { prayerName, translate, type Lang } from '../lib/i18n';
import type { PrayerName } from '../services/prayer-api';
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
  /** Carried on the data so the widget components stay pure renderers. */
  lang: Lang;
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

export const EMPTY_WIDGET_DATA: WidgetData = emptyWidgetData('en');

/**
 * The placeholder card, in the user's language. A function rather than a
 * constant because the widget task renders it before any data exists, and even
 * "Open DeenQuest" should not appear in English on a Bangla phone.
 */
export function emptyWidgetData(lang: Lang): WidgetData {
  return {
    hasData: false,
    lang,
    locationLabel: translate(lang, 'widget.openApp'),
    hijri: '',
    activeName: '',
    activeEnds12: '',
    nextName: '—',
    nextTime12: translate(lang, 'widget.setLocationShort'),
    prayers: [],
    makruhLabel: '',
    makruhIsNow: false,
  };
}

/** "HH:MM" from a Date, so the shared to12h formatter can be reused. */
function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function computeWidgetData(
  raw: RawTimings | null,
  now: Date = new Date(),
  lang: Lang = 'en',
): WidgetData {
  if (!raw) return emptyWidgetData(lang);
  const windows = buildPrayerWindows(raw);
  if (windows.length === 0) return emptyWidgetData(lang);

  const next = getNextPrayer(windows, now);
  const active = getActivePrayer(windows, now);
  const makruhNow = currentMakruh(windows, now);
  const makruh = makruhNow ?? upcomingMakruh(windows, now);

  const prayers: WidgetPrayer[] = windows.map((w) => ({
    name: prayerName(lang, w.name),
    time12: to12h(w.time),
    isNext: !!next && next.name === w.name,
    isActive: !!active && active.name === w.name,
  }));

  return {
    hasData: true,
    lang,
    locationLabel: raw.locationLabel || translate(lang, 'widget.myLocation'),
    hijri: raw.hijri,
    activeName: active ? prayerName(lang, active.name) : '',
    activeEnds12: active ? to12h(hhmm(active.end)) : '',
    nextName: next ? prayerName(lang, next.name) : '—',
    nextTime12: next ? to12h(next.time) : '',
    prayers,
    makruhLabel: makruh
      ? makruhNow
        ? translate(lang, 'widget.noPrayerNow', { time: to12h(hhmm(makruh.end)) })
        : translate(lang, 'widget.noPrayer', {
          from: to12h(hhmm(makruh.start)),
          to: to12h(hhmm(makruh.end)),
          reason: translate(lang, `makruh.${makruh.key}` as 'makruh.sunrise'),
        })
      : '',
    makruhIsNow: !!makruhNow,
  };
}
