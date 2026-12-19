// The onboarding promises "We'll remind you 1 day before your trial ends".
// This keeps that promise: right after a purchase that starts a free trial,
// a local notification is scheduled for the day before the first charge.

import * as Notifications from 'expo-notifications';
import { loadLanguage, translate } from './i18n';

const ID = 'deenquest-trial-ends';
const DAY = 24 * 60 * 60 * 1000;

export async function scheduleTrialReminder(trialDays: number): Promise<void> {
  // A one-day trial has no "day before"; nothing to promise.
  if (trialDays < 2) return;
  const lang = await loadLanguage();
  await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: {
      title: translate(lang, 'pw.trialEndsTitle'),
      body: translate(lang, 'pw.trialEndsBody'),
      data: { screen: 'Profile' },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(Date.now() + (trialDays - 1) * DAY),
    },
  }).catch(() => {});
}
