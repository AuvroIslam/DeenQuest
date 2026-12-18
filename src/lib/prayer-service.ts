// ── Prayer orchestration ─────────────────────────────────────────────
// Single entry point for "give me today's prayer timings" used by the
// Salah screen, the Home card, the notification scheduler and the widget.

import { fetchTimings, localISODate, RawTimings } from '../services/prayer-api';
import {
  getCachedTimings,
  getPrayerLocation,
  getPrayerSettings,
  sameSpot,
  setCachedTimings,
} from './prayer-storage';

/**
 * Timings for today. Serves a same-day cache instantly; otherwise fetches
 * from Aladhan and caches. On network failure, falls back to the last cached
 * timings (even if stale) so the UI/widget still shows something.
 */
export async function getTodayTimings(forceRefresh = false): Promise<RawTimings | null> {
  const cached = await getCachedTimings();
  const today = localISODate();
  const loc = await getPrayerLocation();
  if (!loc) return cached; // no location chosen yet

  // Today's cache only counts if it is for where the user now is. Without the
  // location check, a phone that moved city kept serving the old city's times
  // for the rest of the day.
  const cacheFits = !!cached && cached.dateISO === today && sameSpot(cached, loc);
  if (!forceRefresh && cacheFits) return cached;

  try {
    const settings = await getPrayerSettings();
    const fresh = await fetchTimings({
      latitude: loc.latitude,
      longitude: loc.longitude,
      method: settings.method,
      madhab: settings.madhab,
      locationLabel: loc.label,
    });
    await setCachedTimings(fresh);
    return fresh;
  } catch {
    return cached; // offline — last known is better than nothing
  }
}
