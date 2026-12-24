import { Bookmark, BookmarkCheck, Pause, Play } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { isBookmarked, toggleBookmark } from '../lib/firestore';
import { triggerHaptic } from '../lib/haptics';
import { AyahQueuePlayer, formatRate, nextRate } from '../lib/quran-audio';
import { getSurah } from '../services/quran-api';
import { fontsFor, RADIUS, fitLines } from '../theme';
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
  const { colors, translationId, hapticsEnabled, reciteRate, setReciteRate, t, lang } = useTheme();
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
  const ayahsRef = useRef<AyahData[]>([]);

  // One player for the life of the component. The callbacks only touch state
  // setters and the markRead helper, both stable, so the queue survives every
  // re-render — re-creating it would drop the buffered lookahead each time an
  // ayah gets marked read.
  const playerRef = useRef<AyahQueuePlayer | null>(null);
  if (playerRef.current === null) {
    playerRef.current = new AyahQueuePlayer({
      onTrack: (i) => setPlayingIndex(i),
      onPlayingChange: setIsAudioPlaying,
      onTrackFinished: (i) => markRead(i),
      onQueueEnd: () => setPlayingIndex(null),
      onError: () => setPlayingIndex(null),
    });
  }
  const player = playerRef.current;

  useEffect(() => { ayahsRef.current = ayahs; }, [ayahs]);

  // Feed the queue whenever the ayah list changes. Keyed by verse, so marking
  // one read (which rebuilds the array) is a no-op for the player.
  useEffect(() => {
    player.setTracks(ayahs.map((a) => ({
      key: `${surahNumber}:${a.numberInSurah}`,
      url: a.audioUrl,
    })));
  }, [ayahs, player, surahNumber]);

  useEffect(() => { player.setRate(reciteRate); }, [player, reciteRate]);

  useEffect(() => () => { player.release(); }, [player]);

  useEffect(() => {
    fetchAyahs();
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

  const playAyah = async (index: number) => {
    if (playingIndex === index) {
      await (isAudioPlaying ? player.pause() : player.resume());
      return;
    }
    await player.playAt(index);
  };

  const handleGlobalPlayPause = async () => {
    if (playingIndex !== null) {
      await (isAudioPlaying ? player.pause() : player.resume());
      return;
    }
    const firstUnread = ayahsRef.current.findIndex((a) => !a.read);
    await player.playAt(firstUnread >= 0 ? firstUnread : 0);
  };

  const cycleRate = () => {
    triggerHaptic(hapticsEnabled, 'tick');
    setReciteRate(nextRate(reciteRate));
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
    player.stop();
    const lastAyah = startAyah + ayahCount - 1;
    if (lastAyah >= totalInSurah) {
      const nextSurah = surahNumber < 114 ? surahNumber + 1 : 1;
      onComplete(nextSurah, 1);
    } else {
      onComplete(surahNumber, lastAyah + 1);
    }
  };

  const allRead = ayahs.length > 0 && ayahs.every((a) => a.read);

  const f = fontsFor(lang);
  const styles = useMemo(() => StyleSheet.create(fitLines({
    container: { paddingHorizontal: 20, paddingTop: 8, gap: 12, paddingBottom: 40 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
    loadingText: { fontFamily: f.body, color: colors.textMuted, fontSize: 15 },
    errorText: { fontFamily: f.body, color: colors.textSub, fontSize: 15, textAlign: 'center' },
    retryBtn: { paddingHorizontal: 24, height: 48, justifyContent: 'center', borderRadius: RADIUS.full, backgroundColor: colors.surface },
    retryText: { fontFamily: f.bold, color: colors.primary, fontSize: 15 },

    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 4 },
    titleBlock: { flex: 1, minWidth: 0 },
    headerControls: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
    rateBtn: {
      minWidth: 48, height: 36, paddingHorizontal: 10, borderRadius: RADIUS.full,
      backgroundColor: colors.surface, borderWidth: 1.5, borderColor: 'transparent',
      alignItems: 'center', justifyContent: 'center',
    },
    rateBtnOn: { borderColor: colors.primary },
    rateText: { fontFamily: f.bold, color: colors.textSub, fontSize: 13, fontVariant: ['tabular-nums'] },
    rateTextOn: { color: colors.primary },
    globalPlayBtn: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    globalPlayBtnActive: { backgroundColor: colors.primary },
    title: { fontFamily: f.display, color: colors.text, fontSize: 32, lineHeight: 38, letterSpacing: -0.6 },
    sub: { fontFamily: f.body, color: colors.textMuted, fontSize: 15, marginTop: 2 },

    ayahCard: { backgroundColor: colors.surface, borderRadius: RADIUS.lg, padding: 18, gap: 12 },
    // Read ayahs step back a little instead of lighting up.
    ayahCardRead: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line },
    ayahHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    bmBtn: { padding: 6, alignItems: 'center', justifyContent: 'center' },
    playBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
    playBtnActive: { backgroundColor: colors.primaryBg },

    arabic: { color: colors.text, fontSize: 28, textAlign: 'right', lineHeight: 54, writingDirection: 'rtl' },
    transliteration: { fontFamily: f.light, color: colors.textMuted, fontSize: 14, fontStyle: 'italic' },
    translation: { fontFamily: f.body, color: colors.textSub, fontSize: 16, lineHeight: 24 },

    markReadBtn: { alignSelf: 'flex-start', paddingHorizontal: 16, height: 36, justifyContent: 'center', borderRadius: RADIUS.full, backgroundColor: colors.raised },
    markReadText: { fontFamily: f.bold, color: colors.primary, fontSize: 13 },

    completeBtn: {
      backgroundColor: colors.primary, borderRadius: RADIUS.full, height: 56,
      alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 8,
    },
    completeBtnDim: { opacity: 0.6 },
    completeBtnText: { fontFamily: f.bold, color: colors.onPrimary, fontSize: 17 },
  })), [colors, f]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>{t('rs.loading')}</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{t('rs.failed')}</Text>
        <Pressable onPress={fetchAyahs} style={styles.retryBtn}>
          <Text style={styles.retryText}>{t('common.tryAgain')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
      <View style={styles.titleRow}>
        <View style={styles.titleBlock}>
          <Text style={styles.title}>{t('rs.title')}</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {t('rs.range', { surah: surahName, from: startAyah, to: startAyah + ayahs.length - 1 })}
          </Text>
        </View>
        <View style={styles.headerControls}>
          <Pressable
            onPress={cycleRate}
            style={[styles.rateBtn, reciteRate !== 1 && styles.rateBtnOn]}
            accessibilityLabel={t('quran.speedA11y', { rate: formatRate(reciteRate) })}
          >
            <Text style={[styles.rateText, reciteRate !== 1 && styles.rateTextOn]}>
              {formatRate(reciteRate)}
            </Text>
          </Pressable>
          <Pressable
            onPress={handleGlobalPlayPause}
            style={[styles.globalPlayBtn, (playingIndex !== null && isAudioPlaying) && styles.globalPlayBtnActive]}
          >
            {(playingIndex !== null && isAudioPlaying)
              ? <Pause size={18} color={colors.white} fill={colors.white} />
              : <Play size={18} color={colors.primary} fill={colors.primary} />}
          </Pressable>
        </View>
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
                <Text style={styles.markReadText}>{t('rs.markRead')}</Text>
              </Pressable>
            )}
          </View>
        );
      })}

      <Pressable
        onPress={handleComplete}
        onPressIn={() => setCompletePressed(true)}
        onPressOut={() => setCompletePressed(false)}
        style={[styles.completeBtn, !allRead && styles.completeBtnDim, completePressed && { opacity: 0.85, transform: [{ scale: 0.985 }] }]}
      >
        <Text style={styles.completeBtnText}>{t('rs.complete')}</Text>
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
