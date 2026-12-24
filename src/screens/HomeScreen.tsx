import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { BookOpen, Flame, MapPin, Zap } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArchCard } from '../components/ArchCard';
import { Icon } from '../components/Icon';
import { UpgradeBanner } from '../components/UpgradeBanner';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { formatLeft } from '../lib/i18n';
import { getDailySessionCount, getUserProfile } from '../lib/firestore';
import { displayStreak, getStreakState } from '../lib/streakUtils';
import { triggerHaptic } from '../lib/haptics';
import { getTodayTimings } from '../lib/prayer-service';
import { onPrayerLocationChange } from '../lib/prayer-storage';
import { getSurahList } from '../services/quran-api';
import {
  buildPrayerWindows, currentMakruh, getActivePrayer, getNextPrayer, NextPrayer, to12h,
} from '../services/prayer-api';
import { QuranProgress } from '../types';
import { fontsFor, RADIUS, type AppColors, fitLines, FONTS } from '../theme';

export default function HomeScreen() {
  const { uid, user } = useAuth();
  const { colors, hapticsEnabled, t, pn, lang } = useTheme();
  const navigation = useNavigation<any>();
  const styles = useMemo(() => makeStyles(colors, lang), [colors, lang]);

  const [loading, setLoading] = useState(true);
  const [streak, setStreak] = useState(0);
  const [xp, setXp] = useState(0);
  const [progress, setProgress] = useState<QuranProgress | null>(null);
  const [surahName, setSurahName] = useState('');
  const [sessionsToday, setSessionsToday] = useState(0);
  const [doneToday, setDoneToday] = useState(false);
  const [next, setNext] = useState<NextPrayer | null>(null);
  const [active, setActive] = useState<any>(null);
  const [now, setNow] = useState(new Date());
  const windowsRef = useRef<any[]>([]);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Prayer card (best-effort — only if a location is set).
  const loadPrayer = useCallback(async () => {
    try {
      const raw = await getTodayTimings();
      if (raw) {
        const windows = buildPrayerWindows(raw);
        windowsRef.current = windows;
        const nowDate = new Date();
        setNext(getNextPrayer(windows, nowDate));
        setActive(getActivePrayer(windows, nowDate));
      }
    } catch {
      // no location yet — card falls back to a prompt
    }
  }, []);

  // The app can notice the user has travelled while this screen is showing;
  // the card must move to the new city's times, not wait for a refocus.
  useEffect(() => onPrayerLocationChange(() => { loadPrayer(); }), [loadPrayer]);

  const load = useCallback(async () => {
    if (!uid) return;
    try {
      const [profile, surahs, sessions] = await Promise.all([
        getUserProfile(uid),
        getSurahList().catch(() => []),
        getDailySessionCount(uid).catch(() => 0),
      ]);
      if (profile) {
        const last = profile.lastSessionDate ?? null;
        setStreak(displayStreak(last, profile.streak ?? 0));
        setXp(profile.xp ?? 0);
        setDoneToday(getStreakState(last) === 'done_today');
        const prog = profile.quranProgress ?? { surahNumber: 1, ayahNumber: 1 };
        setProgress(prog);
        const meta = surahs.find((s) => s.number === prog.surahNumber);
        setSurahName(meta?.englishName ?? `Surah ${prog.surahNumber}`);
      }
      setSessionsToday(sessions);
    } catch {
      // keep whatever we have
    } finally {
      setLoading(false);
    }
    await loadPrayer();
  }, [uid, loadPrayer]);

  useFocusEffect(useCallback(() => {
    load();
    tickRef.current = setInterval(() => {
      const nowDate = new Date();
      setNow(nowDate);
      if (windowsRef.current.length > 0) {
        setNext(getNextPrayer(windowsRef.current, nowDate));
        setActive(getActivePrayer(windowsRef.current, nowDate));
      }
    }, 1000);
    return () => { if (tickRef.current) clearInterval(tickRef.current); };
  }, [load]));

  const displayName = user?.displayName?.split(' ')[0] ?? user?.email?.split('@')[0] ?? '';
  const remaining = next ? formatLeft(lang, next.start.getTime() - now.getTime()) : '';
  const activeRemaining = active ? formatLeft(lang, active.end.getTime() - now.getTime()) : '';

  // The three makruh periods are defined once in prayer-api so this card and
  // the Salah list can never disagree about them.
  const makruhNow = useMemo(() => currentMakruh(windowsRef.current, now), [now]);
  const discouraged = makruhNow
    ? t(makruhNow.key === 'sunrise' ? 'makruh.nowSunrise'
      : makruhNow.key === 'zenith' ? 'makruh.nowZenith' : 'makruh.nowSunset')
    : null;

  const startReading = () => {
    triggerHaptic(hapticsEnabled, 'medium');
    navigation.navigate('Reading');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.greeting}>
            {t('home.salaam')}{displayName ? `, ${displayName}` : ''}
          </Text>
          <Text style={styles.title}>{t('tab.today')}</Text>
        </View>

        <UpgradeBanner />

        {/* The prayer niche. Inside a window the deadline leads; between
            windows the next prayer does. */}
        <Pressable onPress={() => navigation.navigate('Salah')} accessibilityRole="button">
          <ArchCard>
            {active ? (
              <>
                <Text style={styles.archLabel}>{t('home.endsAt', { name: pn(active.name) })}</Text>
                <Text style={styles.archTime}>{to12h(active.end.toTimeString().slice(0, 5))}</Text>
                <Text style={styles.archNote}>{t('home.remaining', { time: activeRemaining })}</Text>
                <Text style={styles.archCaption}>{t('home.started', { time: to12h(active.time) })}</Text>
              </>
            ) : next ? (
              <>
                <Text style={styles.archLabel}>{t('home.nextPrayer')}</Text>
                <Text style={styles.archName}>{pn(next.name)}</Text>
                <Text style={styles.archTime}>{to12h(next.time)}</Text>
                <Text style={styles.archNote}>{t('home.in', { time: remaining })}</Text>
              </>
            ) : (
              <>
                <MapPin size={22} color={colors.primary} />
                <Text style={styles.archName}>{t('home.prayerTimes')}</Text>
                <Text style={styles.archCaption}>{t('home.setLocation')}</Text>
              </>
            )}
            {discouraged && <Text style={styles.archWarning}>{discouraged}</Text>}
          </ArchCard>
        </Pressable>

        {/* Daily reading */}
        <View style={styles.card}>
          <View style={styles.cardTop}>
            <Icon name="star" size={14} color={colors.primary} shade={colors.primaryDark} />
            <Text style={styles.kicker}>
              {doneToday
                ? (sessionsToday === 1 ? t('home.sessionOne') : t('home.sessionMany', { n: sessionsToday }))
                : t('home.quranFinish')}
            </Text>
          </View>
          <Text style={styles.cardTitle}>{doneToday ? t('home.readMore') : t('home.todaysReading')}</Text>
          <Text style={styles.cardBody}>{doneToday ? t('home.readMoreSub') : t('home.readingSub')}</Text>
          {progress && (
            <View style={styles.place}>
              <BookOpen size={14} color={colors.textMuted} />
              <Text style={styles.placeText}>
                {surahName}, {t('home.ayah', { n: progress.ayahNumber })}
              </Text>
            </View>
          )}
          <Pressable
            onPress={startReading}
            style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>{doneToday ? t('home.keepGoing') : t('home.beginNow')}</Text>
          </Pressable>
        </View>

        {/* Streak and XP, quiet */}
        <View style={styles.strip}>
          <View style={styles.stripItem}>
            <Flame size={18} color={colors.primary} fill={colors.primary} />
            <Text style={styles.stripValue}>{streak}</Text>
            <Text style={styles.stripLabel}>{t('home.streak')}</Text>
          </View>
          <View style={styles.stripItem}>
            <Zap size={18} color={colors.primary} fill={colors.primary} />
            <Text style={styles.stripValue}>{xp}</Text>
            <Text style={styles.stripLabel}>{t('home.xp')}</Text>
          </View>
        </View>

        {loading && <ActivityIndicator color={colors.primary} style={{ marginTop: 12 }} />}
      </ScrollView>
    </SafeAreaView>
  );
}

function makeStyles(colors: AppColors, lang: string) {
  const f = fontsFor(lang);
  return StyleSheet.create(fitLines({
    safe: { flex: 1, backgroundColor: colors.bg },
    scroll: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32, gap: 14 },

    header: { gap: 2, marginBottom: 6 },
    greeting: { fontFamily: f.body, fontSize: 15, color: colors.textMuted },
    title: { fontFamily: f.display, fontSize: 40, lineHeight: 46, color: colors.text, letterSpacing: -0.8 },

    archLabel: { fontFamily: f.semi, fontSize: 14, color: colors.textMuted, textAlign: 'center' },
    archName: { fontFamily: f.displayBold, fontSize: 24, color: colors.textSub, marginTop: 6, textAlign: 'center' },
    // Digits stay Latin in every language, so big numbers keep the Latin face.
    archTime: {
      fontFamily: FONTS.display, fontSize: 58, lineHeight: 64, color: colors.text,
      letterSpacing: -1.5, marginTop: 4, fontVariant: ['tabular-nums'],
    },
    archNote: { fontFamily: f.bold, fontSize: 16, color: colors.primary, marginTop: 6 },
    archCaption: { fontFamily: f.body, fontSize: 13, color: colors.textMuted, marginTop: 8, textAlign: 'center' },
    archWarning: { fontFamily: f.semi, fontSize: 13, color: colors.danger, marginTop: 12, textAlign: 'center' },

    card: { backgroundColor: colors.surface, borderRadius: RADIUS.lg, padding: 20, gap: 8 },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    kicker: { fontFamily: f.semi, fontSize: 13, color: colors.primary },
    cardTitle: { fontFamily: f.display, fontSize: 26, lineHeight: 31, color: colors.text, letterSpacing: -0.4 },
    cardBody: { fontFamily: f.light, fontSize: 16, lineHeight: 23, color: colors.textSub },
    place: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
    placeText: { fontFamily: f.semi, fontSize: 14, color: colors.textMuted },
    button: {
      marginTop: 10, backgroundColor: colors.primary, borderRadius: RADIUS.full,
      height: 54, alignItems: 'center', justifyContent: 'center',
    },
    buttonPressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
    buttonText: { fontFamily: f.bold, fontSize: 17, color: colors.onPrimary },

    strip: { flexDirection: 'row', gap: 10 },
    stripItem: {
      flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8,
      backgroundColor: colors.surface, borderRadius: RADIUS.full, paddingHorizontal: 16, height: 52,
    },
    stripValue: { fontFamily: f.display, fontSize: 20, color: colors.text },
    stripLabel: { fontFamily: f.body, fontSize: 14, color: colors.textMuted },
  }));
}
