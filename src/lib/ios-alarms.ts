// Ringing prayer alarms on iOS 26+, through AlarmKit (modules/salah-alarmkit).
//
// The schedule itself comes from salah-reminders.ts, the same `buildInstants`
// Android uses; this file only talks to the native module. On Android, and on
// iOS before 26, the module is missing or reports "unsupported", and every
// function here is a harmless no-op.

import { requireOptionalNativeModule } from 'expo';
import { Linking, Platform } from 'react-native';

type AuthState = 'authorized' | 'denied' | 'notDetermined' | 'unsupported';

interface SalahAlarmKitModule {
  isSupported(): boolean;
  authorizationStatus(): AuthState;
  requestAuthorization(): Promise<AuthState>;
  setAlarms(times: number[], titles: string[], stopLabel: string, tintHex: string): Promise<number>;
  testAlarm(seconds: number, title: string, stopLabel: string, tintHex: string): Promise<boolean>;
  cancelAll(): Promise<void>;
}

const Native = Platform.OS === 'ios' ? requireOptionalNativeModule<SalahAlarmKitModule>('SalahAlarmKit') : null;

/** The alarm accent: DeenQuest's emerald. */
const TINT = '#1F5C46';

/**
 * How far ahead alarms are armed. Every launch, resume and settings change
 * re-arms, so two weeks keeps ringing through a long stretch of not opening
 * the app without handing AlarmKit hundreds of alarms.
 */
export const IOS_ALARM_DAYS = 14;
/** Backstop on how many alarms one sync arms. */
export const IOS_ALARM_MAX = 120;

/** True on iOS 26+, where AlarmKit can ring prayer alarms. */
export function iosAlarmsSupported(): boolean {
  try {
    return !!Native?.isSupported();
  } catch {
    return false;
  }
}

export function iosAlarmAuth(): AuthState {
  if (!iosAlarmsSupported()) return 'unsupported';
  try {
    return Native!.authorizationStatus();
  } catch {
    return 'unsupported';
  }
}

/**
 * Whether alarms may ring, asking once if the user hasn't decided yet. Called
 * when the alarm sheet opens, so the system prompt appears exactly when
 * someone is about to set an alarm.
 */
export async function ensureIosAlarmAuth(): Promise<boolean> {
  if (!iosAlarmsSupported()) return false;
  const now = iosAlarmAuth();
  if (now === 'authorized') return true;
  if (now === 'denied') return false;
  const next = await Native!.requestAuthorization().catch(() => 'denied' as AuthState);
  return next === 'authorized';
}

/** Replaces every armed alarm with `alarms`. Returns how many were armed. */
export async function setIosAlarms(alarms: { t: number; title: string }[], stopLabel: string): Promise<number> {
  if (!iosAlarmsSupported()) return 0;
  if (alarms.length === 0) {
    await Native!.cancelAll().catch(() => {});
    return 0;
  }
  return Native!.setAlarms(
    alarms.map((a) => a.t),
    alarms.map((a) => a.title),
    stopLabel,
    TINT,
  ).catch(() => 0);
}

export async function testIosAlarm(seconds: number, title: string, stopLabel: string): Promise<boolean> {
  if (!(await ensureIosAlarmAuth())) return false;
  return Native!.testAlarm(seconds, title, stopLabel, TINT).catch(() => false);
}

/** DeenQuest's page in Settings, where the Alarms switch lives. */
export function openIosAlarmSettings(): Promise<boolean> {
  return Linking.openSettings().then(() => true, () => false);
}
