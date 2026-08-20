// ── Prayer sync ──────────────────────────────────────────────────────
// Refresh today's timings, then keep the two side effects in step:
// reschedule adhan notifications and push fresh data to the widgets.

import { RawTimings } from '../services/prayer-api';
import { updatePrayerWidgets } from '../widgets/updateWidgets';
import { scheduleSalahAlarms, schedulePrayerNotifications } from './notifications';
import { getTodayTimings } from './prayer-service';
import { getPrayerSettings } from './prayer-storage';

export async function syncPrayerData(forceRefresh = false): Promise<RawTimings | null> {
  const raw = await getTodayTimings(forceRefresh);
  if (raw) {
    const settings = await getPrayerSettings();
    await schedulePrayerNotifications(raw, settings).catch(() => {});
    // Alarms are rule-based, so they must be recomputed from today's window
    // every refresh — that's what keeps them following the drifting times.
    await scheduleSalahAlarms(raw, settings).catch(() => {});
    await updatePrayerWidgets().catch(() => {});
  }
  return raw;
}
