// ── Prayer sync ──────────────────────────────────────────────────────
// Refresh today's timings, then keep the two side effects in step:
// reschedule adhan notifications and push fresh data to the widgets.

import { RawTimings } from '../services/prayer-api';
import { updatePrayerWidgets } from '../widgets/updateWidgets';
import { schedulePrayerNotifications } from './notifications';
import { followDeviceLocation } from './location';
import { getTodayTimings } from './prayer-service';
import { getPrayerSettings } from './prayer-storage';

export async function syncPrayerData(forceRefresh = false): Promise<RawTimings | null> {
  // Travelled since last time? Then today's times — and the cached calendar
  // the alarms come from — must be refetched for the new place.
  const moved = await followDeviceLocation().catch(() => null);
  const raw = await getTodayTimings(forceRefresh || !!moved);
  if (raw) {
    const settings = await getPrayerSettings();
    await schedulePrayerNotifications(raw, settings).catch(() => {});
    await updatePrayerWidgets().catch(() => {});
  }
  return raw;
}
