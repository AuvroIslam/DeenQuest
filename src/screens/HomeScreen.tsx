import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { BookOpen, ChevronRight, Clock, Flame, MapPin, Zap } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, ImageBackground, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getDailySessionCount, getUserProfile } from '../lib/firestore';
import { displayStreak, getStreakState } from '../lib/streakUtils';
import { triggerHaptic } from '../lib/haptics';
import { getTodayTimings } from '../lib/prayer-service';
import { onPrayerLocationChange } from '../lib/prayer-storage';
import { getSurahList } from '../services/quran-api';
import {
  buildPrayerWindows, currentMakruh, formatRemaining, getActivePrayer, getNextPrayer, NextPrayer, to12h,
} from '../services/prayer-api';
import { upper } from '../lib/i18n';
import { QuranProgress } from '../types';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';

export default function HomeScreen() {
  const { uid, user } = useAuth();
  const { colors, isDark, hapticsEnabled, t, pn, lang } = useTheme();
  const navigation = useNavigation<any>();
  const styles = useMemo(() => makeStyles(colors), [colors]);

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
  const [ctaPressed, setCtaPressed] = useState(false);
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

  const displayName = user?.displayName?.split(' ')[0] ?? user?.email?.split('@')[0] ?? 'there';
  const remaining = next ? formatRemaining(next.start.getTime() - now.getTime()) : '';
  
  const activeRemaining = active ? formatRemaining(active.end.getTime() - now.getTime()) : '';
  
  // The three makruh periods are defined once in prayer-api so this card and
  // the Salah list can never disagree about them.
  const makruhNow = useMemo(() => currentMakruh(windowsRef.current, now), [now]);
  const isDiscouragedTime = makruhNow
    ? t(makruhNow.key === 'sunrise' ? 'makruh.nowSunrise'
      : makruhNow.key === 'zenith' ? 'makruh.nowZenith' : 'makruh.nowSunset')
    : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Greeting */}
        <View style={styles.greeting}>
          <Text style={styles.greetingSub}>{t('home.salaam')}</Text>
          <Text style={styles.greetingName}>{displayName} ✦</Text>
        </View>

        {/* Streak + XP */}
        <View style={styles.statsCard}>
          <View style={styles.statCol}>
            <View style={styles.flameCircle}><Flame size={20} color="#FF6B35" fill="#FF6B35" /></View>
            <View>
              <Text style={styles.statLabel}>{t('home.streak')}</Text>
              <Text style={styles.statValue}>{streak} <Text style={styles.statUnit}>{t('common.days')}</Text></Text>
            </View>
          </View>
          <View style={styles.vDivider} />
          <View style={styles.statCol}>
            <View style={styles.zapCircle}><Zap size={20} color={colors.primary} fill={colors.primary} /></View>
            <View>
              <Text style={styles.statLabel}>{t('home.xp')}</Text>
              <Text style={[styles.statValue, { color: colors.primaryDark }]}>{xp}</Text>
            </View>
          </View>
        </View>

        {/* Daily reading CTA */}
        <ImageBackground
          source={isDark ? require('../../elementsApp/homecardBGmoonDark.png') : require('../../elementsApp/homecardBGmoon.png')}
          style={styles.readingCard}
          imageStyle={styles.readingCardBg}
        >
          <View style={styles.readingContent}>
            <View style={styles.readingBadge}>
              <BookOpen size={11} color={colors.primary} />
              <Text style={styles.readingBadgeText}>
                {doneToday
                  ? (sessionsToday === 1 ? t('home.sessionOne') : t('home.sessionMany', { n: sessionsToday }))
                  : t('home.quranFinish')}
              </Text>
            </View>
            <View style={styles.readingRow}>
              <Image source={require('../../elementsApp/reading-removebg-preview.png')} style={styles.readingChar} />
              <View style={styles.readingText}>
                <Text style={styles.readingTitle}>{doneToday ? t('home.readMore') : t('home.todaysReading')}</Text>
                <Text style={styles.readingSub}>
                  {doneToday ? t('home.readMoreSub') : t('home.readingSub')}
                </Text>
                {progress && (
                  <View style={styles.progressPill}>
                    <BookOpen size={11} color={colors.primary} />
                    <Text style={styles.progressPillText}>
                      {surahName} · {t('home.ayah', { n: progress.ayahNumber })}
                    </Text>
                  </View>
                )}
              </View>
            </View>
            <Pressable
              onPressIn={() => setCtaPressed(true)}
              onPressOut={() => setCtaPressed(false)}
              onPress={() => { triggerHaptic(hapticsEnabled, 'medium'); navigation.navigate('Reading'); }}
              style={[styles.readingBtn, DEPTH.button, ctaPressed && DEPTH.buttonPressed]}
            >
              <Text style={styles.readingBtnText}>{doneToday ? t('home.keepGoing') : t('home.beginNow')}</Text>
            </Pressable>
          </View>
        </ImageBackground>

        {/* Current prayer card */}
        <Pressable style={styles.prayerCard} onPress={() => navigation.navigate('Salah')}>
          {active ? (
            <View style={{ flex: 1 }}>
              {/* Inside a window, the deadline is what matters — how long is
                  left to pray, not when it opened. So the end time leads and
                  the start is demoted to a caption. */}
              <Text style={styles.prayerLabel}>
                {t('home.endsAt', { name: upper(lang, pn(active.name)) })}
              </Text>
              <Text style={styles.prayerTimeHero}>
                {to12h(active.end.toTimeString().slice(0, 5))}
              </Text>
              <View style={styles.prayerRemain}>
                <Clock size={14} color={colors.primary} />
                <Text style={styles.prayerRemainTextActive}>{t('home.remaining', { time: activeRemaining })}</Text>
              </View>
              <Text style={styles.prayerTimeSub}>{t('home.started', { time: to12h(active.time) })}</Text>
              {isDiscouragedTime && (
                <Text style={styles.prayerWarning}>{isDiscouragedTime}</Text>
              )}
            </View>
          ) : next ? (
            <View style={{ flex: 1 }}>
              <Text style={styles.prayerLabel}>{t('home.nextPrayer')}</Text>
              <Text style={styles.prayerName}>{pn(next.name)}</Text>
              <Text style={styles.prayerTimeHero}>{to12h(next.time)}</Text>
              <View style={styles.prayerRemain}>
                <Clock size={14} color={colors.textMuted} />
                <Text style={styles.prayerRemainText}>{t('home.in', { time: remaining })}</Text>
              </View>
              {isDiscouragedTime && (
                <Text style={styles.prayerWarning}>{isDiscouragedTime}</Text>
              )}
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              <Text style={styles.prayerTimeHero}>{t('home.prayerTimes')}</Text>
              <View style={styles.prayerRemain}>
                <MapPin size={12} color={colors.textMuted} />
                <Text style={styles.prayerRemainText}>{t('home.setLocation')}</Text>
              </View>
            </View>
          )}
          <ChevronRight size={18} color={colors.textMuted} />
        </Pressable>

        {loading && <ActivityIndicator color={colors.primary} style={{ marginTop: 12 }} />}
      </ScrollView>
    </SafeAreaView>
  );
}

function makeStyles(colors: AppColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    scroll: { paddingBottom: 100, paddingTop: 12, gap: 4 },

    greeting: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
    greetingSub: { fontSize: 13, color: colors.textMuted, fontWeight: '600' },
    greetingName: { fontSize: 24, color: colors.text, fontWeight: '800' },

    statsCard: {
      flexDirection: 'row', alignItems: 'center',
      marginHorizontal: 16, marginBottom: 8,
      backgroundColor: colors.card, borderRadius: RADIUS.xl,
      borderWidth: 1, borderColor: colors.cardBorder,
      borderBottomWidth: 3, borderBottomColor: colors.cardBorder,
      padding: 14,
    },
    statCol: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
    flameCircle: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#FFF0EB', alignItems: 'center', justifyContent: 'center' },
    zapCircle: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.primaryBg, alignItems: 'center', justifyContent: 'center' },
    vDivider: { width: 1, height: 44, backgroundColor: colors.cardBorder, marginHorizontal: 8 },
    statLabel: { fontSize: 10, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.8 },
    statValue: { fontSize: 18, fontWeight: '800', color: colors.text, lineHeight: 24 },
    statUnit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },

    readingCard: {
      marginHorizontal: 16, marginTop: 8, borderRadius: RADIUS.xl,
      overflow: 'hidden', marginBottom: 12, backgroundColor: colors.bgDeep, ...SHADOW.strong,
    },
    readingCardBg: { borderRadius: RADIUS.xl, opacity: 0.7 },
    readingContent: { padding: 16, gap: 12 },
    readingBadge: {
      flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start',
      backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: RADIUS.full,
    },
    readingBadgeText: { color: colors.primary, fontSize: 11, fontWeight: '700' },
    readingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    readingChar: { width: 84, height: 104, resizeMode: 'contain' },
    readingText: { flex: 1, gap: 4 },
    readingTitle: { color: colors.text, fontSize: 18, fontWeight: '800', lineHeight: 24, letterSpacing: -0.3 },
    readingSub: { color: colors.textSub, fontSize: 12 },
    progressPill: {
      flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, alignSelf: 'flex-start',
      backgroundColor: colors.primaryBg, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 3,
      borderWidth: 1, borderColor: colors.cardBorder,
    },
    progressPillText: { color: colors.primary, fontSize: 11, fontWeight: '700' },
    readingBtn: { backgroundColor: colors.primary, borderRadius: RADIUS.xl, paddingVertical: 15, alignItems: 'center' },
    readingBtnText: { color: colors.white, fontSize: 16, fontWeight: '800', letterSpacing: 0.3 },

    prayerCard: {
      flexDirection: 'row', alignItems: 'center', gap: 14,
      marginHorizontal: 16, marginTop: 8, marginBottom: 12,
      backgroundColor: colors.card, borderRadius: RADIUS.xl,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      padding: 24, minHeight: 200, ...SHADOW.card,
    },
    prayerIcon: {
      width: 46, height: 46, borderRadius: 14, backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center',
    },
    prayerIconImg: { width: 28, height: 28, tintColor: colors.primary },
    prayerLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.9 },
    prayerName: { color: colors.textSub, fontSize: 20, fontWeight: '800', marginTop: 6, letterSpacing: -0.3 },
    // The headline number: large enough to read at a glance from across a room.
    prayerTimeHero: {
      color: colors.text, fontSize: 46, fontWeight: '800',
      marginTop: 6, letterSpacing: -1.5,
    },
    prayerTimeSub: { color: colors.textMuted, fontSize: 12, fontWeight: '600', marginTop: 10 },
    prayerRemain: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
    prayerRemainText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
    prayerRemainTextActive: { color: colors.primary, fontSize: 15, fontWeight: '700' },
    prayerWarning: { color: '#FF6B35', fontSize: 11, fontWeight: '600', marginTop: 10, fontStyle: 'italic' },
  });
}
