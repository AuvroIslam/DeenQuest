import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { DARK_COLORS, LIGHT_COLORS, type AppColors } from '../theme';
import { DEFAULT_RECITE_RATE, loadReciteRate, saveReciteRate, type ReciteRate } from '../lib/quran-audio';
import {
  DEFAULT_LANG, loadLanguage, prayerName, QURAN_EDITION_FOR, saveLanguage, translate,
  type Lang, type StringKey, type TVars,
} from '../lib/i18n';
import { applyDirection, restartApp } from '../lib/layout-direction';
import { syncSalahReminders } from '../lib/salah-reminders';
import { DEFAULT_TRANSLATION_ID } from '../lib/translations';
import { getUserProfile, updateUserPreferences } from '../lib/firestore';
import type { AlarmTarget } from '../services/prayer-api';
import { useAuth } from './AuthContext';

const THEME_KEY = '@deenquest/theme';
const TRANSLATION_KEY = '@deenquest/translation';
const HAPTICS_KEY = '@deenquest/haptics';

interface ThemeContextValue {
  isDark: boolean;
  colors: AppColors;
  toggleTheme: () => void;
  translationId: string;
  setTranslationId: (id: string) => void;
  hapticsEnabled: boolean;
  toggleHaptics: () => void;
  /** Recitation speed, shared by the Quran reader and the reading session. */
  reciteRate: ReciteRate;
  setReciteRate: (rate: ReciteRate) => void;
  /** UI language. Quran translation is a separate choice — see translationId. */
  lang: Lang;
  setLang: (lang: Lang, opts?: { deferRestart?: boolean }) => void;
  /** Look up a UI string in the current language. */
  t: (key: StringKey, vars?: TVars) => string;
  /** A prayer's name in the current language. */
  pn: (name: AlarmTarget) => string;
}

const ThemeContext = createContext<ThemeContextValue>({
  isDark: false,
  colors: LIGHT_COLORS,
  toggleTheme: () => {},
  translationId: DEFAULT_TRANSLATION_ID,
  setTranslationId: () => {},
  hapticsEnabled: true,
  toggleHaptics: () => {},
  reciteRate: DEFAULT_RECITE_RATE,
  setReciteRate: () => {},
  lang: DEFAULT_LANG,
  setLang: () => {},
  t: (key) => translate(DEFAULT_LANG, key),
  pn: (name) => name,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { uid } = useAuth();
  // Light (parchment) is the default look; a stored 'dark' choice wins below.
  const [isDark, setIsDark] = useState(false);
  const [translationId, setTranslationIdState] = useState(DEFAULT_TRANSLATION_ID);
  const [hapticsEnabled, setHapticsEnabled] = useState(true);
  const [reciteRate, setReciteRateState] = useState<ReciteRate>(DEFAULT_RECITE_RATE);
  const [lang, setLangState] = useState<Lang>(DEFAULT_LANG);

  useEffect(() => { loadReciteRate().then(setReciteRateState); }, []);
  useEffect(() => {
    loadLanguage().then((l) => {
      setLangState(l);
      // Keeps the stored direction right; it takes effect on the next start.
      applyDirection(l);
    });
  }, []);

  // Load local preferences from AsyncStorage on mount
  useEffect(() => {
    AsyncStorage.multiGet([THEME_KEY, TRANSLATION_KEY, HAPTICS_KEY]).then((pairs) => {
      const themeVal = pairs[0][1];
      const transVal = pairs[1][1];
      const hapticsVal = pairs[2][1];
      if (themeVal !== null) setIsDark(themeVal === 'dark');
      if (transVal !== null) setTranslationIdState(transVal);
      if (hapticsVal !== null) setHapticsEnabled(hapticsVal !== 'off');
    }).catch(() => {});
  }, []);

  // When user signs in, load their Firestore preferences (overrides local)
  useEffect(() => {
    if (!uid) return;
    getUserProfile(uid).then((profile) => {
      if (!profile) return;
      if (profile.preferredTheme) {
        const dark = profile.preferredTheme === 'dark';
        setIsDark(dark);
        AsyncStorage.setItem(THEME_KEY, profile.preferredTheme).catch(() => {});
      }
      if (profile.preferredTranslationId) {
        setTranslationIdState(profile.preferredTranslationId);
        AsyncStorage.setItem(TRANSLATION_KEY, String(profile.preferredTranslationId)).catch(() => {});
      }
    }).catch(() => {});
  }, [uid]);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      // The native alarm screen reads the theme from the labels sent with the
      // schedule, so re-send once the choice is stored.
      AsyncStorage.setItem(THEME_KEY, next ? 'dark' : 'light')
        .then(() => syncSalahReminders())
        .catch(() => {});
      if (uid) updateUserPreferences(uid, { preferredTheme: next ? 'dark' : 'light' }).catch(() => {});
      return next;
    });
  }, [uid]);

  const setTranslationId = useCallback((id: string) => {
    setTranslationIdState(id);
    AsyncStorage.setItem(TRANSLATION_KEY, id).catch(() => {});
    if (uid) updateUserPreferences(uid, { preferredTranslationId: id }).catch(() => {});
  }, [uid]);

  const toggleHaptics = useCallback(() => {
    setHapticsEnabled((prev) => {
      const next = !prev;
      AsyncStorage.setItem(HAPTICS_KEY, next ? 'on' : 'off').catch(() => {});
      return next;
    });
  }, []);

  const setReciteRate = useCallback((rate: ReciteRate) => {
    setReciteRateState(rate);
    saveReciteRate(rate).catch(() => {});
  }, []);

  /**
   * Switching language also moves the *Quran* translation to that language's
   * edition (QURAN_EDITION_FOR), but only for someone still on the untouched
   * English default. Anyone who has deliberately chosen an edition keeps it.
   * Moving between a left-to-right and a right-to-left language restarts the
   * app, because Android only mirrors the layout on a fresh start.
   * Onboarding passes `deferRestart` (its progress lives in React state, so a
   * restart would send the user back to the intro) and restarts at the end.
   */
  const setLang = useCallback((next: Lang, opts?: { deferRestart?: boolean }) => {
    setLangState(next);
    // The alarm screen and notifications are drawn natively from labels handed
    // down with the schedule, so re-send them once the new language is stored.
    const edition = QURAN_EDITION_FOR[next];
    if (edition && translationId === DEFAULT_TRANSLATION_ID) {
      setTranslationId(edition);
    }
    const needsRestart = applyDirection(next);
    saveLanguage(next)
      .then(() => syncSalahReminders())
      .catch(() => {})
      .finally(() => {
        // Give the translation choice a moment to be stored before the restart.
        if (needsRestart && !opts?.deferRestart) setTimeout(restartApp, 400);
      });
  }, [translationId, setTranslationId]);

  const t = useCallback(
    (key: StringKey, vars?: TVars) => translate(lang, key, vars),
    [lang],
  );
  const pn = useCallback((name: AlarmTarget) => prayerName(lang, name), [lang]);

  return (
    <ThemeContext.Provider value={{
      isDark,
      colors: isDark ? DARK_COLORS : LIGHT_COLORS,
      toggleTheme,
      translationId,
      setTranslationId,
      hapticsEnabled,
      toggleHaptics,
      reciteRate,
      setReciteRate,
      lang,
      setLang,
      t,
      pn,
    }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
