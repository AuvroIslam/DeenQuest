// Right-to-left layout for Urdu, Arabic and Persian.
//
// React Native mirrors the whole layout (rows, paddings, icons) when
// I18nManager says the app is RTL, but Android only reads that flag when the
// process starts. So switching between an LTR and an RTL language stores the
// new direction and restarts the app through the native module.

import { reloadAppAsync } from 'expo';
import { I18nManager, NativeModules, Platform } from 'react-native';
import { isRTL, type Lang } from './i18n';

/**
 * Store the layout direction for `lang`. Returns true when it differs from
 * the direction this process started with, i.e. a restart is needed.
 */
export function applyDirection(lang: Lang): boolean {
  const rtl = isRTL(lang);
  // allowRTL(false) also keeps an English UI left-to-right on a phone whose
  // system language is Arabic.
  I18nManager.allowRTL(rtl);
  I18nManager.forceRTL(rtl);
  return I18nManager.isRTL !== rtl;
}

/**
 * Restart the app so a direction change takes effect. Android restarts the
 * process through the native module; iOS reloads the React Native host, which
 * re-reads the stored direction.
 */
export function restartApp(): void {
  if (Platform.OS === 'ios') {
    reloadAppAsync('layout direction changed').catch(() => {});
    return;
  }
  if (Platform.OS !== 'android') return;
  const mod = NativeModules.SalahAlarmModule as { restartApp?: () => void } | undefined;
  mod?.restartApp?.();
}
