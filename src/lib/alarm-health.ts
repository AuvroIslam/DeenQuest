// ── Will an alarm actually ring on this phone? ───────────────────────
//
// Everything that can silence an alarm, read in one place so the reliability
// sheet and the Salah screen's warning banner can never disagree. Some of it
// Android reports (exact alarms, notifications, full-screen, battery); the
// brand-specific autostart switch it does not, so that one rests on the
// user saying they have done it.

import * as Notifications from 'expo-notifications';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import type { StringKey } from './i18n';
import { AlarmGuideState, getAlarmGuide } from './prayer-storage';
import { AlarmHealth, getAlarmHealth } from './salah-reminders';

/** Phone makers grouped by whose battery manager they ship. */
export type Brand = 'xiaomi' | 'oppo' | 'vivo' | 'huawei' | 'samsung' | 'other';

export function brandOf(manufacturer: string): Brand {
  const m = manufacturer.toLowerCase();
  if (/xiaomi|redmi|poco/.test(m)) return 'xiaomi';
  if (/oppo|realme|oneplus/.test(m)) return 'oppo';
  if (/vivo|iqoo/.test(m)) return 'vivo';
  if (/huawei|honor/.test(m)) return 'huawei';
  if (/samsung/.test(m)) return 'samsung';
  return 'other';
}

/** "Xiaomi", "Realme" — for "Xiaomi phones are strict…". Empty when generic. */
export function brandLabel(manufacturer: string): string {
  if (brandOf(manufacturer) === 'other' || brandOf(manufacturer) === 'samsung') return '';
  const m = manufacturer.trim();
  if (!m) return '';
  return m === m.toUpperCase() && m.length <= 4 ? m : m[0].toUpperCase() + m.slice(1).toLowerCase();
}

/** Brands whose "clear all" in Recents kills apps outright. */
export function brandKillsFromRecents(manufacturer: string): boolean {
  return ['xiaomi', 'oppo', 'vivo', 'huawei'].includes(brandOf(manufacturer));
}

export type CheckId = 'exact' | 'notif' | 'fsi' | 'battery' | 'autostart';

export interface Check {
  id: CheckId;
  ok: boolean;
  /** Required: an alarm will not ring (or cannot be stopped) without it. */
  required: boolean;
  title: StringKey;
  body: StringKey;
}

export interface HealthSnapshot {
  health: AlarmHealth | null;
  notifGranted: boolean;
  notifCanAsk: boolean;
  guide: AlarmGuideState;
}

const AUTOSTART_BODY: Record<Brand, StringKey> = {
  xiaomi: 'rel.autostart.xiaomi',
  oppo: 'rel.autostart.oppo',
  vivo: 'rel.autostart.vivo',
  huawei: 'rel.autostart.huawei',
  samsung: 'rel.autostart.other',
  other: 'rel.autostart.other',
};

/** The checks that apply to this phone, most important first. */
export function checksFor(s: HealthSnapshot): Check[] {
  const h = s.health;
  if (!h) return [];
  const out: Check[] = [
    { id: 'exact', ok: h.canScheduleExact, required: true, title: 'rel.exactTitle', body: 'rel.exactBody' },
    { id: 'notif', ok: s.notifGranted, required: true, title: 'rel.notifTitle', body: 'rel.notifBody' },
  ];
  // Android 14+ only; older versions grant it with the install.
  if (h.sdk >= 34) {
    out.push({ id: 'fsi', ok: h.canFullScreen, required: false, title: 'rel.fsiTitle', body: 'rel.fsiBody' });
  }
  out.push({
    id: 'battery', ok: h.ignoringBatteryOptimizations, required: false,
    title: 'rel.batteryTitle', body: 'rel.batteryBody',
  });
  if (h.hasAutostartScreen) {
    out.push({
      id: 'autostart', ok: s.guide.autostartDone, required: false,
      title: 'rel.autostartTitle', body: AUTOSTART_BODY[brandOf(h.manufacturer)],
    });
  }
  return out;
}

/**
 * Live view of the checks. Re-reads whenever the app returns to the
 * foreground, because every fix happens in a system settings screen.
 */
export function useAlarmHealth() {
  const [snap, setSnap] = useState<HealthSnapshot>({
    health: null, notifGranted: true, notifCanAsk: true,
    guide: { seen: true, autostartDone: false },
  });
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const [health, perm, guide] = await Promise.all([
      getAlarmHealth(),
      Notifications.getPermissionsAsync().catch(() => null),
      getAlarmGuide(),
    ]);
    setSnap({
      health,
      notifGranted: perm ? perm.status === 'granted' : true,
      notifCanAsk: perm ? perm.canAskAgain : true,
      guide,
    });
    setLoaded(true);
  }, []);

  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  /** Ask in-app when Android still allows it, otherwise open App info. */
  const requestNotifications = useCallback(async () => {
    if (snap.notifCanAsk) {
      await Notifications.requestPermissionsAsync().catch(() => {});
      refresh();
    } else {
      Linking.openSettings().catch(() => {});
    }
  }, [snap.notifCanAsk, refresh]);

  return { ...snap, loaded, checks: checksFor(snap), refresh, requestNotifications };
}
