import { Audio } from 'expo-av';
import { Bookmark, BookmarkCheck, Pause, Play } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { isBookmarked, toggleBookmark } from '../lib/firestore';
import { triggerHaptic } from '../lib/haptics';
import { getSurah } from '../services/quran-api';
import { DEPTH, RADIUS, SHADOW } from '../theme';
import BookmarkCollectionModal from './BookmarkCollectionModal';

interface AyahData {
  numberInSurah: number;
  arabic: string;
  transliteration: string;
  translation: string;
  audioUrl: string;
  read: boolean;
}

interface Props {
  surahName: string;
  surahNumber: number;
  startAyah: number;
  ayahCount: number;
  onComplete: (nextSurah: number, nextAyah: number) => void;
}

export default function QuranReadingSession({ surahName, surahNumber, startAyah, ayahCount, onComplete }: Props) {
  const { uid } = useAuth();
  const { colors, translationId, hapticsEnabled } = useTheme();
  const [ayahs, setAyahs] = useState<AyahData[]>([]);
  const [bookmarked, setBookmarked] = useState<Record<string, boolean>>({});
  const [bmLoading, setBmLoading] = useState<Record<string, boolean>>({});
  const [bmModalVerse, setBmModalVerse] = useState<{
    verseKey: string; arabic: string; translation: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [totalInSurah, setTotalInSurah] = useState(0);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [completePressed, setCompletePressed] = useState(false);
  const soundRef = useRef<Audio.Sound | null>(null);
  const ayahsRef = useRef<AyahData[]>([]);

  useEffect(() => { ayahsRef.current = ayahs; }, [ayahs]);

  useEffect(() => {
    fetchAyahs();
    return () => { soundRef.current?.unloadAsync().catch(() => {}); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surahNumber, startAyah, ayahCount]);

  const fetchAyahs = async () => {
    setLoading(true);
    setError(false);
    const safeSurah = Math.max(1, Math.min(114, surahNumber));
    try {
      const all = await getSurah(safeSurah, translationId);
      const total = all.length;
      const safeStart = Math.max(1, Math.min(startAyah, total));
      const slice = all.slice(safeStart - 1, safeStart - 1 + ayahCount);

      const sessionAyahs: AyahData[] = slice.map((v) => ({
        numberInSurah: v.numberInSurah,
        arabic: v.arabic,
        transliteration: v.transliteration,
        translation: v.translation,
        audioUrl: v.audioUrl,
        read: false,
      }));

      setAyahs(sessionAyahs);
      setTotalInSurah(total);

      if (uid) {
        const keys = sessionAyahs.map((a) => `${safeSurah}:${a.numberInSurah}`);
        const results = await Promise.all(keys.map((k) => isBookmarked(uid, k).catch(() => false)));
        const map: Record<string, boolean> = {};
        keys.forEach((k, i) => { map[k] = results[i]; });
        setBookmarked(map);
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  const startPlaying = async (index: number) => {
    const all = ayahsRef.current;
    if (index < 0 || index >= all.length) return;
    if (soundRef.current) {
      await soundRef.current.stopAsync().catch(() => {});
      await soundRef.current.unloadAsync().catch(() => {});
      soundRef.current = null;
    }
    setPlayingIndex(index);
    setIsAudioPlaying(true);
    try {
      await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
      const { sound } = await Audio.Sound.createAsync(
        { uri: all[index].audioUrl },
        { shouldPlay: true },
      );
      soundRef.current = sound;
      sound.setOnPlaybackStatusUpdate((status) => {
        if (!status.isLoaded) return;
        if (status.didJustFinish) {
          sound.unloadAsync();
          soundRef.current = null;
          markRead(index);
          const next = index + 1;
          if (next < ayahsRef.current.length) {
            startPlaying(next);
          } else {
            setPlayingIndex(null);
            setIsAudioPlaying(false);
          }
        }
      });
    } catch {
      setPlayingIndex(null);
      setIsAudioPlaying(false);
    }
  };

  const playAyah = async (index: number) => {
    if (playingIndex === index && soundRef.current) {
      if (isAudioPlaying) {
        await soundRef.current.pauseAsync().catch(() => {});
        setIsAudioPlaying(false);
      } else {
        await soundRef.current.playAsync().catch(() => {});
        setIsAudioPlaying(true);
      }
      return;
    }
    await startPlaying(index);
  };

  const handleGlobalPlayPause = async () => {
    if (playingIndex !== null && soundRef.current) {
      if (isAudioPlaying) {
        await soundRef.current.pauseAsync().catch(() => {});
        setIsAudioPlaying(false);
      } else {
        await soundRef.current.playAsync().catch(() => {});
        setIsAudioPlaying(true);
      }
      return;
    }
    const firstUnread = ayahsRef.current.findIndex((a) => !a.read);
    await startPlaying(firstUnread >= 0 ? firstUnread : 0);
  };

  const handleBookmark = async (verseKey: string, arabic: string, translation: string) => {
    if (!uid || bmLoading[verseKey]) return;
    if (bookmarked[verseKey]) {
      setBookmarked((prev) => ({ ...prev, [verseKey]: false }));
      setBmLoading((prev) => ({ ...prev, [verseKey]: true }));
      try {
        await toggleBookmark(uid, { verseKey, surahName, arabic, translation });
      } catch {
        setBookmarked((prev) => ({ ...prev, [verseKey]: true }));
      } finally {
        setBmLoading((prev) => ({ ...prev, [verseKey]: false }));
      }
    } else {
      setBmModalVerse({ verseKey, arabic, translation });
    }
  };

  const markRead = (index: number) => {
    setAyahs((prev) => prev.map((a, i) => (i === index ? { ...a, read: true } : a)));
  };

  const handleComplete = () => {
    triggerHaptic(hapticsEnabled, 'medium');
    soundRef.current?.stopAsync().catch(() => {});
    soundRef.current?.unloadAsync().catch(() => {});
    const lastAyah = startAyah + ayahCount - 1;
    if (lastAyah >= totalInSurah) {
      const nextSurah = surahNumber < 114 ? surahNumber + 1 : 1;
      onComplete(nextSurah, 1);
    } else {
      onComplete(surahNumber, lastAyah + 1);
    }
  };

  const allRead = ayahs.length > 0 && ayahs.every((a) => a.read);

  const styles = useMemo(() => StyleSheet.create({
    container: { padding: 16, gap: 14, paddingBottom: 40 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
    loadingText: { color: colors.textMuted, fontSize: 14 },
    errorText: { color: colors.textSub, fontSize: 14, textAlign: 'center' },
    retryBtn: {
      paddingHorizontal: 24, paddingVertical: 12, borderRadius: RADIUS.full,
      backgroundColor: colors.primaryBg, borderWidth: 1.5, borderColor: colors.primary,
    },
    retryText: { color: colors.primary, fontWeight: '600' },

    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    globalPlayBtn: {
      width: 44, height: 44, borderRadius: 22,
      backgroundColor: colors.primaryBg,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      alignItems: 'center', justifyContent: 'center',
      ...SHADOW.card,
    },
    globalPlayBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    title: { color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
    sub: { color: colors.textSub, fontSize: 14, marginTop: 2 },

    ayahCard: {
      backgroundColor: colors.card, borderRadius: RADIUS.xl,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      padding: 16, gap: 10, ...SHADOW.card,
    },
    ayahCardRead: { borderColor: `${colors.primary}66`, backgroundColor: colors.primaryBg },
    ayahHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    bmBtn: { padding: 6, alignItems: 'center', justifyContent: 'center' },
    playBtn: {
      width: 36, height: 36, borderRadius: 18,
      backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center',
      borderWidth: 1, borderColor: colors.cardBorder,
    },
    playBtnActive: { backgroundColor: `${colors.primary}18`, borderColor: colors.primary },

    arabic: {
      color: colors.text, fontSize: 22, textAlign: 'right',
      lineHeight: 40, writingDirection: 'rtl',
    },
    transliteration: {
      color: colors.textMuted, fontSize: 12, fontStyle: 'italic', textAlign: 'center',
    },
    translation: { color: colors.textSub, fontSize: 13, lineHeight: 20 },

    markReadBtn: {
      alignSelf: 'flex-start',
      paddingHorizontal: 14, paddingVertical: 6,
      borderRadius: RADIUS.full, borderWidth: 1,
      borderColor: colors.primary, backgroundColor: colors.primaryBg,
    },
    markReadText: { color: colors.primary, fontSize: 12, fontWeight: '600' },

    completeBtn: {
      backgroundColor: colors.primary, borderRadius: RADIUS.xl,
      paddingVertical: 17, alignItems: 'center', justifyContent: 'center',
      flexDirection: 'row', gap: 8, marginTop: 8,
      ...SHADOW.glow(colors.primary),
      ...DEPTH.button,
    },
    completeBtnDim: { opacity: 0.7 },
    completeBtnText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  }), [colors]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading Quran…</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Could not load ayahs. Check your connection.</Text>
        <Pressable onPress={fetchAyahs} style={styles.retryBtn}>
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.titleRow}>
        <View>
          <Text style={styles.title}>Today's Reading</Text>
          <Text style={styles.sub}>{surahName} · Ayahs {startAyah}–{startAyah + ayahs.length - 1}</Text>
        </View>
        <Pressable
          onPress={handleGlobalPlayPause}
          style={[styles.globalPlayBtn, (playingIndex !== null && isAudioPlaying) && styles.globalPlayBtnActive]}
        >
          {(playingIndex !== null && isAudioPlaying)
            ? <Pause size={18} color={colors.white} fill={colors.white} />
            : <Play size={18} color={colors.primary} fill={colors.primary} />}
        </Pressable>
      </View>

      {ayahs.map((ayah, index) => {
        const verseKey = `${surahNumber}:${ayah.numberInSurah}`;
        const isBm = bookmarked[verseKey] ?? false;
        return (
          <View key={ayah.numberInSurah} style={[styles.ayahCard, ayah.read && styles.ayahCardRead]}>
            <View style={styles.ayahHeader}>
              <Pressable
                onPress={() => handleBookmark(verseKey, ayah.arabic, ayah.translation)}
                style={styles.bmBtn}
                disabled={bmLoading[verseKey]}
              >
                {bmLoading[verseKey]
                  ? <ActivityIndicator size={13} color={colors.primary} />
                  : isBm
                    ? <BookmarkCheck size={15} color={colors.primary} />
                    : <Bookmark size={15} color={colors.textMuted} />}
              </Pressable>
              <Pressable
                onPress={() => { triggerHaptic(hapticsEnabled, 'tick'); playAyah(index); }}
                style={[styles.playBtn, playingIndex === index && styles.playBtnActive]}
              >
                {playingIndex === index && isAudioPlaying
                  ? <Pause size={16} color={colors.primary} fill={colors.primary} />
                  : <Play size={16} color={colors.primary} fill={colors.primary} />}
              </Pressable>
            </View>

            <Text style={styles.arabic}>{ayah.arabic}</Text>
            {ayah.transliteration ? (
              <Text style={styles.transliteration}>{ayah.transliteration}</Text>
            ) : null}
            <Text style={styles.translation}>{ayah.translation}</Text>

            {!ayah.read && (
              <Pressable onPress={() => { triggerHaptic(hapticsEnabled, 'tick'); markRead(index); }} style={styles.markReadBtn}>
                <Text style={styles.markReadText}>Mark as read</Text>
              </Pressable>
            )}
          </View>
        );
      })}

      <Pressable
        onPress={handleComplete}
        onPressIn={() => setCompletePressed(true)}
        onPressOut={() => setCompletePressed(false)}
        style={[styles.completeBtn, !allRead && styles.completeBtnDim, completePressed && DEPTH.buttonPressed]}
      >
        <Text style={styles.completeBtnText}>Complete Session</Text>
      </Pressable>

      {bmModalVerse && uid && (
        <BookmarkCollectionModal
          uid={uid}
          verseKey={bmModalVerse.verseKey}
          surahName={surahName}
          arabic={bmModalVerse.arabic}
          translation={bmModalVerse.translation}
          onClose={() => setBmModalVerse(null)}
          onSaved={(added) => {
            const vk = bmModalVerse.verseKey;
            setBookmarked((prev) => ({ ...prev, [vk]: added }));
            setBmModalVerse(null);
          }}
        />
      )}
    </ScrollView>
  );
}
