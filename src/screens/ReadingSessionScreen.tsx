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
import { DEPTH, RADIUS, SHADOW } from '../theme';

export default function ReadingSessionScreen() {
  const { uid } = useAuth();
  const { colors, hapticsEnabled } = useTheme();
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

  const styles = useMemo(() => StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', gap: 12,
      paddingHorizontal: 16, paddingVertical: 12,
    },
    closeBtn: {
      width: 36, height: 36, borderRadius: 18,
      backgroundColor: colors.surfaceDark,
      alignItems: 'center', justifyContent: 'center',
    },
    headerTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

    doneWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 18 },
    doneChar: { width: 150, height: 150, resizeMode: 'contain' },
    doneTitle: { color: colors.text, fontSize: 26, fontWeight: '800', textAlign: 'center' },
    doneSub: { color: colors.textSub, fontSize: 15, textAlign: 'center', lineHeight: 22 },
    statsRow: { flexDirection: 'row', gap: 12, marginTop: 4 },
    statCard: {
      alignItems: 'center', gap: 4, paddingVertical: 14, paddingHorizontal: 22,
      backgroundColor: colors.card, borderRadius: RADIUS.xl,
      borderWidth: 1.5, borderColor: colors.cardBorder, ...SHADOW.card,
    },
    statValue: { color: colors.text, fontSize: 20, fontWeight: '800' },
    statLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
    btnPrimary: {
      backgroundColor: colors.primary, borderRadius: RADIUS.xl,
      paddingVertical: 16, alignItems: 'center', width: '100%',
      ...SHADOW.glow(colors.primary), ...DEPTH.button,
    },
    btnPrimaryText: { color: colors.white, fontSize: 16, fontWeight: '700' },
    btnGhost: { paddingVertical: 12, alignItems: 'center', width: '100%' },
    btnGhostText: { color: colors.primary, fontSize: 15, fontWeight: '700' },
  }), [colors]);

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
          <Image source={require('../../elementsApp/celebrating-removebg-preview.png')} style={styles.doneChar} />
          <Text style={styles.doneTitle}>MashaAllah!</Text>
          <Text style={styles.doneSub}>You completed today's reading. A little every day — and you finish the Quran.</Text>
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Flame size={20} color="#FF6B35" fill="#FF6B35" />
              <Text style={styles.statValue}>{result?.streak ?? 0}</Text>
              <Text style={styles.statLabel}>DAY STREAK</Text>
            </View>
            <View style={styles.statCard}>
              <Zap size={20} color={colors.primary} fill={colors.primary} />
              <Text style={styles.statValue}>+{result?.xp ?? 10}</Text>
              <Text style={styles.statLabel}>XP EARNED</Text>
            </View>
          </View>
          <Pressable style={styles.btnPrimary} onPress={() => { triggerHaptic(hapticsEnabled, 'light'); navigation.navigate('Home'); }}>
            <Text style={styles.btnPrimaryText}>Back to Home</Text>
          </Pressable>
          <Pressable style={styles.btnGhost} onPress={() => { triggerHaptic(hapticsEnabled, 'light'); load(); }}>
            <Text style={styles.btnGhostText}>Read another session</Text>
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
        <Text style={styles.headerTitle}>Daily Reading</Text>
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
