import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { BookOpen, ChevronRight, Clock, Flame, MapPin, Zap } from 'lucide-react-native';
import React, { useCallback, useMemo, useRef, useState } from 'react';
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
import { getSurahList } from '../services/quran-api';
import {
  buildPrayerWindows, formatRemaining, getNextPrayer, NextPrayer, to12h,
} from '../services/prayer-api';
import { QuranProgress } from '../types';
import { DEPTH, RADIUS, SHADOW, type AppColors } from '../theme';

export default function HomeScreen() {
  const { uid, user } = useAuth();
  const { colors, isDark, hapticsEnabled } = useTheme();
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
  const [now, setNow] = useState(new Date());
  const [ctaPressed, setCtaPressed] = useState(false);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
    // Prayer card (best-effort — only if a location is set)
    try {
      const raw = await getTodayTimings();
      if (raw) setNext(getNextPrayer(buildPrayerWindows(raw), new Date()));
    } catch {
      // no location yet — card falls back to a prompt
    }
  }, [uid]);

  useFocusEffect(useCallback(() => {
    load();
    tickRef.current = setInterval(() => setNow(new Date()), 1000);
    return () => { if (tickRef.current) clearInterval(tickRef.current); };
  }, [load]));

  const displayName = user?.displayName?.split(' ')[0] ?? user?.email?.split('@')[0] ?? 'there';
  const remaining = next ? formatRemaining(next.start.getTime() - now.getTime()) : '';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Greeting */}
        <View style={styles.greeting}>
          <Text style={styles.greetingSub}>Assalamu Alaikum</Text>
          <Text style={styles.greetingName}>{displayName} ✦</Text>
        </View>

        {/* Streak + XP */}
        <View style={styles.statsCard}>
          <View style={styles.statCol}>
            <View style={styles.flameCircle}><Flame size={20} color="#FF6B35" fill="#FF6B35" /></View>
            <View>
              <Text style={styles.statLabel}>STREAK</Text>
              <Text style={styles.statValue}>{streak} <Text style={styles.statUnit}>days</Text></Text>
            </View>
          </View>
          <View style={styles.vDivider} />
          <View style={styles.statCol}>
            <View style={styles.zapCircle}><Zap size={20} color={colors.primary} fill={colors.primary} /></View>
            <View>
              <Text style={styles.statLabel}>XP</Text>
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
                {doneToday ? `${sessionsToday} session${sessionsToday === 1 ? '' : 's'} today` : 'Quran Finish'}
              </Text>
            </View>
            <View style={styles.readingRow}>
              <Image source={require('../../elementsApp/reading-removebg-preview.png')} style={styles.readingChar} />
              <View style={styles.readingText}>
                <Text style={styles.readingTitle}>{doneToday ? 'Read a little more?' : "Today's Reading"}</Text>
                <Text style={styles.readingSub}>
                  {doneToday ? 'You already read today — keep the momentum going.' : 'A few ayahs a day — finish the whole Quran.'}
                </Text>
                {progress && (
                  <View style={styles.progressPill}>
                    <BookOpen size={11} color={colors.primary} />
                    <Text style={styles.progressPillText}>{surahName} · Ayah {progress.ayahNumber}</Text>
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
              <Text style={styles.readingBtnText}>{doneToday ? 'Keep Going' : 'Begin Now'}</Text>
            </Pressable>
          </View>
        </ImageBackground>

        {/* Next prayer card */}
        <Pressable style={styles.prayerCard} onPress={() => navigation.navigate('Salah')}>
          <View style={styles.prayerIcon}>
            <Image
              source={require('../../assets/salah.png')}
              style={styles.prayerIconImg}
              resizeMode="contain"
            />
          </View>
          {next ? (
            <View style={{ flex: 1 }}>
              <Text style={styles.prayerLabel}>NEXT PRAYER</Text>
              <Text style={styles.prayerName}>{next.name} · {to12h(next.time)}</Text>
              <View style={styles.prayerRemain}>
                <Clock size={12} color={colors.textMuted} />
                <Text style={styles.prayerRemainText}>in {remaining}</Text>
              </View>
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              <Text style={styles.prayerName}>Prayer Times</Text>
              <View style={styles.prayerRemain}>
                <MapPin size={12} color={colors.textMuted} />
                <Text style={styles.prayerRemainText}>Set your location to see salah times</Text>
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
      marginHorizontal: 16, marginTop: 4,
      backgroundColor: colors.card, borderRadius: RADIUS.xl,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      padding: 16, ...SHADOW.card,
    },
    prayerIcon: {
      width: 46, height: 46, borderRadius: 14, backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center',
    },
    // Line-art asset is black, so tint it to follow the active theme.
    prayerIconImg: { width: 28, height: 28, tintColor: colors.primary },
    prayerLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
    prayerName: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 1 },
    prayerRemain: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
    prayerRemainText: { color: colors.textMuted, fontSize: 12 },
  });
}
