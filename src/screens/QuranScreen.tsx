import { BookOpen, Bookmark, BookmarkCheck, ChevronRight, Pause, Play, Search } from 'lucide-react-native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Pressable,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getBookmarks, toggleBookmark } from '../lib/firestore';
import { AyahQueuePlayer, formatRate, nextRate } from '../lib/quran-audio';
import { getSurah, getSurahList, SurahAyah, SurahMeta } from '../services/quran-api';
import { RADIUS, SHADOW, type AppColors } from '../theme';
import BookmarkCollectionModal from '../components/BookmarkCollectionModal';

export default function QuranScreen() {
  const { uid } = useAuth();
  const { colors, translationId, reciteRate, setReciteRate, t } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [chapters, setChapters] = useState<SurahMeta[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [selectedChapter, setSelectedChapter] = useState<SurahMeta | null>(null);
  const [ayahs, setAyahs] = useState<SurahAyah[]>([]);
  const [loadingAyahs, setLoadingAyahs] = useState(false);
  const [ayahsError, setAyahsError] = useState(false);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [bookmarkedKeys, setBookmarkedKeys] = useState<Set<string>>(new Set());
  const [bmModalVerse, setBmModalVerse] = useState<{
    verseKey: string; surahName: string; arabic: string; translation: string;
  } | null>(null);
  const ayahsRef = useRef<SurahAyah[]>([]);

  // Created once and kept for the life of the screen so the one-ayah lookahead
  // is not thrown away on every re-render.
  const playerRef = useRef<AyahQueuePlayer | null>(null);
  if (playerRef.current === null) {
    playerRef.current = new AyahQueuePlayer({
      // Highlights the row straight away; the spinner is cleared separately,
      // once the sound is actually rolling.
      onTrack: (_i, track) => setPlayingKey(track.key),
      onPlayingChange: setIsPlaying,
      onQueueEnd: () => { setPlayingKey(null); setLoadingKey(null); },
      onError: () => { setPlayingKey(null); setLoadingKey(null); },
    });
  }
  const player = playerRef.current;

  useEffect(() => { ayahsRef.current = ayahs; }, [ayahs]);

  useEffect(() => {
    player.setTracks(ayahs.map((a) => ({ key: a.verseKey, url: a.audioUrl })));
  }, [ayahs, player]);

  useEffect(() => { player.setRate(reciteRate); }, [player, reciteRate]);

  const loadChapters = () => {
    setLoading(true);
    setError(false);
    getSurahList()
      .then((list) => setChapters(list))
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadChapters(); }, []);

  useEffect(() => () => { player.release(); }, [player]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chapters;
    return chapters.filter(
      (c) =>
        c.englishName.toLowerCase().includes(q) ||
        c.englishNameTranslation.toLowerCase().includes(q) ||
        c.name.includes(query) ||
        String(c.number).includes(q),
    );
  }, [query, chapters]);

  const stopAudio = async () => {
    await player.stop();
    setPlayingKey(null);
    setLoadingKey(null);
  };

  const playVerseByKey = async (verseKey: string) => {
    const index = ayahsRef.current.findIndex((v) => v.verseKey === verseKey);
    if (index < 0) return;
    setLoadingKey(verseKey);
    await player.playAt(index);
    // Guarded: a second tap while this one was loading owns the spinner now.
    setLoadingKey((k) => (k === verseKey ? null : k));
  };

  const handleVersePlay = async (verseKey: string) => {
    if (playingKey === verseKey) {
      await (isPlaying ? player.pause() : player.resume());
      return;
    }
    await playVerseByKey(verseKey);
  };

  const handleGlobalPlayPause = async () => {
    if (!ayahs.length || loadingAyahs) return;
    if (playingKey) {
      await (isPlaying ? player.pause() : player.resume());
      return;
    }
    await playVerseByKey(ayahs[0].verseKey);
  };

  const cycleRate = () => setReciteRate(nextRate(reciteRate));

  const openChapter = async (chapter: SurahMeta) => {
    await stopAudio();
    setSelectedChapter(chapter);
    setLoadingAyahs(true);
    setAyahsError(false);
    setAyahs([]);
    if (uid) {
      getBookmarks(uid).then((bms) => {
        setBookmarkedKeys(new Set(bms.map((b) => b.verseKey)));
      }).catch(() => {});
    }
    try {
      const list = await getSurah(chapter.number, translationId);
      setAyahs(list);
    } catch {
      setAyahsError(true);
    }
    setLoadingAyahs(false);
  };

  if (selectedChapter) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.surahHeader}>
          <Pressable
            onPress={() => { stopAudio(); setSelectedChapter(null); }}
            style={styles.backBtn}
          >
            <ChevronRight size={20} color={colors.primary} style={{ transform: [{ rotate: '180deg' }] }} />
          </Pressable>
          <View style={styles.surahHeaderText}>
            <Text style={styles.surahHeaderName} numberOfLines={1}>{selectedChapter.englishName}</Text>
            <Text style={styles.surahHeaderAr} numberOfLines={1}>{selectedChapter.name}</Text>
          </View>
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
            disabled={loadingAyahs}
            style={[styles.globalPlayBtn, isPlaying && styles.globalPlayBtnActive]}
          >
            {loadingKey ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : isPlaying ? (
              <Pause size={17} color={colors.white} strokeWidth={1.75} />
            ) : (
              <Play size={17} color={colors.primary} strokeWidth={1.75} />
            )}
          </Pressable>
        </View>

        {loadingAyahs ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={styles.loadingText}>{t('quran.loadingSurah')}</Text>
          </View>
        ) : ayahsError ? (
          <View style={styles.loadingWrap}>
            <Text style={styles.loadingText}>{t('quran.surahFailed')}</Text>
            <Pressable onPress={() => openChapter(selectedChapter)} style={styles.retryBtn}>
              <Text style={styles.retryText}>{t('common.tryAgain')}</Text>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={ayahs}
            keyExtractor={(a) => a.verseKey}
            contentContainerStyle={styles.ayahList}
            renderItem={({ item }) => (
              <AyahCard
                ayah={item}
                isSelected={playingKey === item.verseKey}
                isPlaying={playingKey === item.verseKey && isPlaying}
                isLoading={loadingKey === item.verseKey}
                isBookmarked={bookmarkedKeys.has(item.verseKey)}
                onPlay={() => handleVersePlay(item.verseKey)}
                onBookmark={async () => {
                  if (!uid || !selectedChapter) return;
                  const vk = item.verseKey;
                  if (bookmarkedKeys.has(vk)) {
                    setBookmarkedKeys((prev) => { const s = new Set(prev); s.delete(vk); return s; });
                    try {
                      await toggleBookmark(uid, {
                        verseKey: vk,
                        surahName: selectedChapter.englishName,
                        arabic: item.arabic,
                        translation: item.translation,
                      });
                    } catch {
                      setBookmarkedKeys((prev) => { const s = new Set(prev); s.add(vk); return s; });
                    }
                  } else {
                    setBmModalVerse({
                      verseKey: vk,
                      surahName: selectedChapter.englishName,
                      arabic: item.arabic,
                      translation: item.translation,
                    });
                  }
                }}
              />
            )}
          />
        )}

        {bmModalVerse && uid && (
          <BookmarkCollectionModal
            uid={uid}
            verseKey={bmModalVerse.verseKey}
            surahName={bmModalVerse.surahName}
            arabic={bmModalVerse.arabic}
            translation={bmModalVerse.translation}
            onClose={() => setBmModalVerse(null)}
            onSaved={(added) => {
              const vk = bmModalVerse.verseKey;
              setBookmarkedKeys((prev) => {
                const s = new Set(prev);
                if (added) s.add(vk); else s.delete(vk);
                return s;
              });
              setBmModalVerse(null);
            }}
          />
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>{t('quran.title')}</Text>
        <Text style={styles.sub}>{t('quran.surahCount')}</Text>
      </View>
      <View style={styles.searchBar}>
        <Search size={16} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder={t('quran.search')}
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={setQuery}
        />
      </View>
      {loading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : error ? (
        <View style={styles.loadingWrap}>
          <Text style={styles.loadingText}>{t('quran.listFailed')}</Text>
          <Pressable onPress={loadChapters} style={styles.retryBtn}>
            <Text style={styles.retryText}>{t('common.tryAgain')}</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(c) => String(c.number)}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <Pressable style={styles.surahRow} onPress={() => openChapter(item)}>
              <View style={styles.surahNum}>
                <Text style={styles.surahNumText}>{item.number}</Text>
              </View>
              <View style={styles.surahInfo}>
                <Text style={styles.surahName}>{item.englishName}</Text>
                <Text style={styles.surahMeaning}>{item.englishNameTranslation}</Text>
              </View>
              <View style={styles.surahRight}>
                <Text style={styles.surahAr}>{item.name}</Text>
                <Text style={styles.surahCount}>{t('quran.ayahCount', { n: item.numberOfAyahs })}</Text>
              </View>
              <ChevronRight size={16} color={colors.textMuted} />
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

function AyahCard({ ayah, isSelected, isPlaying, isLoading, isBookmarked, onPlay, onBookmark }: {
  ayah: SurahAyah; isSelected: boolean; isPlaying: boolean; isLoading: boolean;
  isBookmarked?: boolean; onPlay: () => void; onBookmark?: () => void;
}) {
  const [meaningOpen, setMeaningOpen] = useState(false);
  const { colors, t } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <View style={[styles.ayahCard, isSelected && styles.ayahCardActive]}>
      <View style={styles.ayahTopRow}>
        <Pressable
          onPress={onPlay}
          style={[styles.playAyahBtn, isPlaying && styles.playAyahBtnActive]}
        >
          {isLoading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : isPlaying ? (
            <Pause size={20} color={colors.white} strokeWidth={1.75} />
          ) : (
            <Play size={20} color={colors.primary} strokeWidth={1.75} />
          )}
        </Pressable>
        <View style={[styles.ayahNumBadge, isSelected && styles.ayahNumBadgeActive]}>
          <Text style={[styles.ayahNum, isSelected && styles.ayahNumActive]}>{ayah.numberInSurah}</Text>
        </View>
      </View>

      <Text style={styles.ayahArabic}>{ayah.arabic}</Text>

      {!!ayah.transliteration && (
        <Text style={styles.ayahTranslit}>{ayah.transliteration}</Text>
      )}

      {meaningOpen && !!ayah.translation && (
        <View style={styles.meaningBox}>
          <Text style={styles.meaningText}>"{ayah.translation}"</Text>
        </View>
      )}

      <View style={styles.ayahActions}>
        {!!ayah.translation && (
          <Pressable onPress={() => setMeaningOpen((v) => !v)} style={styles.actionBtn}>
            <BookOpen size={11} color={meaningOpen ? colors.primary : colors.textMuted} />
            <Text style={[styles.actionBtnText, meaningOpen && styles.actionBtnTextActive]}>
              {t('quran.meaning')}
            </Text>
          </Pressable>
        )}

        {onBookmark && (
          <Pressable onPress={onBookmark} style={styles.actionBtn}>
            {isBookmarked
              ? <BookmarkCheck size={11} color={colors.primary} />
              : <Bookmark size={11} color={colors.textMuted} />}
            <Text style={[styles.actionBtnText, isBookmarked && styles.actionBtnTextActive]}>
              {isBookmarked ? t('quran.saved') : t('quran.save')}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function makeStyles(colors: AppColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
    title: { color: colors.text, fontSize: 26, fontWeight: '800' },
    sub: { color: colors.textSub, fontSize: 13 },
    searchBar: {
      flexDirection: 'row', alignItems: 'center', gap: 10,
      marginHorizontal: 16, marginVertical: 12,
      backgroundColor: colors.card, borderRadius: RADIUS.full,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      paddingHorizontal: 16, paddingVertical: 10, ...SHADOW.card,
    },
    searchInput: { flex: 1, color: colors.text, fontSize: 14 },
    list: { paddingHorizontal: 16, gap: 8, paddingBottom: 100 },
    surahRow: {
      flexDirection: 'row', alignItems: 'center', gap: 12,
      backgroundColor: colors.card, borderRadius: RADIUS.xl,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      padding: 14, ...SHADOW.card,
    },
    surahNum: {
      width: 38, height: 38, borderRadius: 19,
      backgroundColor: colors.primaryBg,
      alignItems: 'center', justifyContent: 'center',
    },
    surahNumText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
    surahInfo: { flex: 1 },
    surahName: { color: colors.text, fontSize: 15, fontWeight: '700' },
    surahMeaning: { color: colors.textSub, fontSize: 12, marginTop: 1 },
    surahRight: { alignItems: 'flex-end', gap: 2 },
    surahAr: { color: colors.textSub, fontSize: 18, fontWeight: '700', textAlign: 'right' },
    surahCount: { color: colors.textMuted, fontSize: 11 },

    surahHeader: {
      // gap tightened from 12: the speed pill is a third control in a row that
      // already had to fit a surah name.
      flexDirection: 'row', alignItems: 'center', gap: 8,
      paddingHorizontal: 16, paddingVertical: 12,
      backgroundColor: colors.card,
      borderBottomWidth: 1, borderBottomColor: colors.cardBorder,
    },
    backBtn: { padding: 4 },
    surahHeaderText: { flex: 1, minWidth: 0 },

    rateBtn: {
      minWidth: 46, height: 32, paddingHorizontal: 9, borderRadius: RADIUS.full,
      backgroundColor: colors.primaryBg,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      alignItems: 'center', justifyContent: 'center',
    },
    rateBtnOn: { borderColor: colors.primary },
    rateText: { color: colors.textSub, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
    rateTextOn: { color: colors.primary },
    surahHeaderName: { color: colors.text, fontSize: 18, fontWeight: '800' },
    surahHeaderAr: { color: colors.primary, fontSize: 14 },

    globalPlayBtn: {
      width: 40, height: 40, borderRadius: 20,
      backgroundColor: colors.primaryBg,
      borderWidth: 1.5, borderColor: colors.cardBorder,
      alignItems: 'center', justifyContent: 'center',
      ...SHADOW.card,
    },
    globalPlayBtnActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },

    loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
    loadingText: { color: colors.textMuted, fontSize: 14, textAlign: 'center' },
    retryBtn: {
      paddingHorizontal: 24, paddingVertical: 12, borderRadius: RADIUS.full,
      backgroundColor: colors.primaryBg, borderWidth: 1.5, borderColor: colors.primary,
    },
    retryText: { color: colors.primary, fontWeight: '600' },

    ayahList: { padding: 16, gap: 14, paddingBottom: 100 },
    ayahCard: {
      borderRadius: RADIUS.xl,
      borderWidth: 1, borderColor: colors.cardBorder,
      padding: 16, gap: 10,
      backgroundColor: colors.card,
      ...SHADOW.card,
    },
    ayahCardActive: {
      borderColor: `${colors.primary}55`,
      backgroundColor: colors.primaryBg,
    },
    ayahTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    ayahNumBadge: {
      backgroundColor: colors.primaryBg, width: 30, height: 30,
      borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    },
    ayahNumBadgeActive: { backgroundColor: colors.primary },
    ayahNum: { color: colors.primary, fontSize: 12, fontWeight: '800' },
    ayahNumActive: { color: colors.white },
    ayahArabic: {
      color: colors.text, fontSize: 24, textAlign: 'right',
      lineHeight: 44, writingDirection: 'rtl',
    },
    ayahTranslit: {
      color: colors.textMuted, fontSize: 12, fontStyle: 'italic',
      textAlign: 'center', lineHeight: 18,
    },
    meaningBox: {
      backgroundColor: `${colors.primary}0A`,
      borderRadius: RADIUS.lg,
      borderWidth: 1, borderColor: `${colors.primary}22`,
      padding: 10,
    },
    meaningText: { color: colors.textSub, fontSize: 13, lineHeight: 20, fontStyle: 'italic' },
    ayahActions: {
      flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap',
      marginTop: 8, paddingTop: 8,
      borderTopWidth: 0.5, borderTopColor: colors.cardBorder,
    },
    playAyahBtn: {
      backgroundColor: colors.primaryBg, borderRadius: RADIUS.full,
      padding: 9, borderWidth: 1, borderColor: colors.cardBorder,
    },
    playAyahBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    actionBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 4,
      paddingVertical: 2,
    },
    actionBtnText: { color: colors.textMuted, fontSize: 11, fontWeight: '400' },
    actionBtnTextActive: { color: colors.primary },
  });
}
