import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Flame, X, Zap } from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import QuranReadingSession from '../components/QuranReadingSession';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { completeReadingSession, getUserProfile } from '../lib/firestore';
import { triggerHaptic } from '../lib/haptics';
import { getSurahList } from '../services/quran-api';
import { AYAHS_PER_SESSION, normalizeTimePerDay, TimePerDay } from '../types';
import { DEPTH, fontsFor, RADIUS, fitLines } from '../theme';
import { Icon } from '../components/Icon';

export default function ReadingSessionScreen() {
  const { uid } = useAuth();
  const { colors, hapticsEnabled, t, lang } = useTheme();
  const navigation = useNavigation<any>();

  const [loading, setLoading] = useState(true);
  const [surahNumber, setSurahNumber] = useState(1);
  const [startAyah, setStartAyah] = useState(1);
  const [timePerDay, setTimePerDay] = useState<TimePerDay>(5);
  const [surahName, setSurahName] = useState('Al-Fatihah');
  const [done, setDone] = useState(false);
  const [result, setResult] = useState<{ streak: number; xp: number } | null>(null);

  const load = useCallback(async () => {
    if (!uid) return;
    setLoading(true);
    setDone(false);
    setResult(null);
    try {
      const [profile, surahs] = await Promise.all([getUserProfile(uid), getSurahList().catch(() => [])]);
      const progress = profile?.quranProgress ?? { surahNumber: 1, ayahNumber: 1 };
      setSurahNumber(progress.surahNumber);
      setStartAyah(progress.ayahNumber);
      setTimePerDay(normalizeTimePerDay(profile?.timePerDay));
      const meta = surahs.find((s) => s.number === progress.surahNumber);
      setSurahName(meta?.englishName ?? `Surah ${progress.surahNumber}`);
    } catch {
      // keep defaults
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const handleComplete = async (nextSurah: number, nextAyah: number) => {
    triggerHaptic(hapticsEnabled, 'heavy');
    setDone(true);
    if (!uid) {
      setResult({ streak: 1, xp: 10 });
      return;
    }
    try {
      const { streak } = await completeReadingSession(uid, { nextSurah, nextAyah, xp: 10 });
      setResult({ streak, xp: 10 });
    } catch {
      setResult({ streak: 0, xp: 10 });
    }
  };

  const ayahCount = AYAHS_PER_SESSION[timePerDay];

  const f = fontsFor(lang);
  const styles = useMemo(() => StyleSheet.create(fitLines({
    safe: { flex: 1, backgroundColor: colors.bg },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    closeBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { fontFamily: f.semi, color: colors.textSub, fontSize: 16 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

    doneWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 16 },
    doneChar: { width: 128, height: 128, borderRadius: 64, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    doneTitle: { fontFamily: f.display, color: colors.text, fontSize: 34, lineHeight: 40, textAlign: 'center', letterSpacing: -0.6 },
    doneSub: { fontFamily: f.body, color: colors.textSub, fontSize: 16, textAlign: 'center', lineHeight: 23 },
    statsRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
    statCard: { alignItems: 'center', gap: 2, paddingVertical: 16, paddingHorizontal: 24, backgroundColor: colors.surface, borderRadius: RADIUS.lg },
    statValue: { fontFamily: f.display, color: colors.text, fontSize: 26 },
    statLabel: { fontFamily: f.body, color: colors.textMuted, fontSize: 13 },
    btnPrimary: { backgroundColor: colors.primary, borderRadius: RADIUS.full, height: 56, alignItems: 'center', justifyContent: 'center', width: '100%' },
    btnPrimaryText: { fontFamily: f.bold, color: colors.onPrimary, fontSize: 17 },
    btnGhost: { height: 48, alignItems: 'center', justifyContent: 'center', width: '100%' },
    btnGhostText: { fontFamily: f.bold, color: colors.primary, fontSize: 16 },
  })), [colors, f]);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.center}><ActivityIndicator size="large" color={colors.primary} /></View>
      </SafeAreaView>
    );
  }

  if (done) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.doneWrap}>
          <View style={styles.doneChar}>
            <Icon name="quran" size={64} color={colors.primary} shade={colors.primaryDark} />
          </View>
          <Text style={styles.doneTitle}>{t('rs.done')}</Text>
          <Text style={styles.doneSub}>{t('rs.doneSub')}</Text>
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Flame size={20} color="#FF6B35" fill="#FF6B35" />
              <Text style={styles.statValue}>{result?.streak ?? 0}</Text>
              <Text style={styles.statLabel}>{t('rs.dayStreak')}</Text>
            </View>
            <View style={styles.statCard}>
              <Zap size={20} color={colors.primary} fill={colors.primary} />
              <Text style={styles.statValue}>+{result?.xp ?? 10}</Text>
              <Text style={styles.statLabel}>{t('rs.xpEarned')}</Text>
            </View>
          </View>
          <Pressable style={styles.btnPrimary} onPress={() => { triggerHaptic(hapticsEnabled, 'light'); navigation.navigate('Home'); }}>
            <Text style={styles.btnPrimaryText}>{t('rs.backHome')}</Text>
          </Pressable>
          <Pressable style={styles.btnGhost} onPress={() => { triggerHaptic(hapticsEnabled, 'light'); load(); }}>
            <Text style={styles.btnGhostText}>{t('rs.another')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => navigation.navigate('Home')} hitSlop={12} style={styles.closeBtn}>
          <X size={22} color={colors.textMuted} />
        </Pressable>
        <Text style={styles.headerTitle}>{t('rs.header')}</Text>
      </View>
      <QuranReadingSession
        surahName={surahName}
        surahNumber={surahNumber}
        startAyah={startAyah}
        ayahCount={ayahCount}
        onComplete={handleComplete}
      />
    </SafeAreaView>
  );
}
