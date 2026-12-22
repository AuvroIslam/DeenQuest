// ── Adhan notifications on iOS ───────────────────────────────────────
// iOS has no AlarmManager, so every reminder is a pre-scheduled local
// notification with a fixed date. iOS keeps at most 64 pending notifications
// per app, so this schedules the next IOS_MAX prayers (about 12 days of five a
// day) and leaves room for the app's other notifications (trial reminder).
// The list is rebuilt every time the app syncs, so it never runs out for
// anyone who opens the app at least once in that span, and the times never
// drift the way a repeating daily trigger would.
//
// No imports from salah-reminders.ts: it imports this file.

import * as Notifications from 'expo-notifications';
import type { AlarmTarget } from '../services/prayer-api';

/** Shared with the old daily-repeat identifiers, so one sweep clears both. */
export const IOS_PRAYER_PREFIX = 'deenquest-prayer-';
const IOS_MAX = 60;

export interface IosReminder {
  n: AlarmTarget;
  t: number;
}

export async function cancelIosPrayerNotifications(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  await Promise.all(
    scheduled
      .filter((n) => n.identifier.startsWith(IOS_PRAYER_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
  );
}

/**
 * Replace every scheduled prayer notification with `reminders` (ascending,
 * future only). `title`/`body` supply the words in the user's language.
 */
export async function scheduleIosPrayerNotifications(
  reminders: IosReminder[],
  title: (r: IosReminder) => string,
  body: (r: IosReminder) => string,
): Promise<number> {
  await cancelIosPrayerNotifications();
  const now = Date.now();
  const next = reminders.filter((r) => r.t > now).slice(0, IOS_MAX);

  let scheduled = 0;
  for (const r of next) {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: `${IOS_PRAYER_PREFIX}${r.n}-${r.t}`,
        content: {
          title: title(r),
          body: body(r),
          sound: true,
          data: { screen: 'Salah' },
          // Prayer time is the kind of thing Focus modes are allowed to let
          // through; needs the time-sensitive entitlement (app.json).
          interruptionLevel: 'timeSensitive',
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.t) },
      });
      scheduled++;
    } catch {
      // One bad entry should not cost the rest of the schedule.
    }
  }
  return scheduled;
}
