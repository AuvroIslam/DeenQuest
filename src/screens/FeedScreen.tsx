// Feed. Reels-style: one story card per screen, centred, so the previous and
// next cards only come into view while you swipe. Each card follows Upscroll:
// illustration, pillar, hook title, the micro story, then like / save / share
// and "Read full story", which opens the article over the feed.
//
// Content is bundled from the story desk by scripts/build-feed.mjs.

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type ViewToken,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../context/ThemeContext';
import { imageFor, prefetchAround, textFor, useFeedStories, type FeedStory } from '../lib/feed';
import type { StringKey } from '../lib/i18n';
import { type AppColors, FONTS, fontsFor, RADIUS } from '../theme';

const PILLAR_KEY: Record<string, StringKey> = {
  quran: 'feed.pillar.quran',
  hadith: 'feed.pillar.hadith',
  seerah: 'feed.pillar.seerah',
  questions: 'feed.pillar.questions',
  why: 'feed.pillar.why',
};

const LIKED_KEY = '@deenquest/feed_liked';
const SAVED_KEY = '@deenquest/feed_saved';

/** A set of story ids kept in AsyncStorage (likes, saves). */
function useIdSet(key: string) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    AsyncStorage.getItem(key)
      .then((raw) => raw && setIds(new Set(JSON.parse(raw) as string[])))
      .catch(() => {});
  }, [key]);
  const toggle = useCallback(
    (id: string) =>
      setIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        AsyncStorage.setItem(key, JSON.stringify([...next])).catch(() => {});
        return next;
      }),
    [key],
  );
  return [ids, toggle] as const;
}

const PAGE_X = 16;
const PAGE_Y = 14;

export default function FeedScreen() {
  const { colors, lang, t, hapticsEnabled } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors, lang, lang), [colors, lang]);
  // English fallback text keeps the Latin faces even when the UI is in another script.
  const latin = useMemo(() => makeStyles(colors, lang, 'en'), [colors, lang]);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [open, setOpen] = useState<FeedStory | null>(null);
  const [liked, toggleLiked] = useIdSet(LIKED_KEY);
  const [saved, toggleSaved] = useIdSet(SAVED_KEY);
  const stories = useFeedStories();
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const first = viewableItems[0];
    if (first?.index != null) setIndex(first.index);
  }).current;
  const [index, setIndex] = useState(0);
  useEffect(() => prefetchAround(stories, index), [stories, index]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox({ w: Math.round(width), h: Math.round(height) });
  };

  const tap = useCallback(() => {
    if (hapticsEnabled) Haptics.selectionAsync().catch(() => {});
  }, [hapticsEnabled]);

  const share = useCallback(
    (s: FeedStory) => {
      const { text } = textFor(s, lang);
      Share.share({ message: `${text.title}\n\n${text.micro}\n\n${t('feed.shareFooter')}` }).catch(() => {});
    },
    [t, lang],
  );

  // The illustration takes what is left after the text, capped at 3:2.
  const cardW = box.w - PAGE_X * 2;
  const imageH = Math.round(Math.min(cardW * (2 / 3), box.h * 0.42));

  const renderItem = useCallback(
    ({ item, index }: { item: FeedStory; index: number }) => {
      const { text, translated } = textFor(item, lang);
      const st = translated ? styles : latin;
      const isLiked = liked.has(item.id);
      const isSaved = saved.has(item.id);
      return (
        <View style={[styles.page, { height: box.h }]}>
          <View style={[styles.card, { maxHeight: box.h - PAGE_Y * 2 - (index === 0 ? 30 : 0) }]}>
            <Image
              source={imageFor(item)}
              style={{ width: cardW, height: imageH }}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />
            <View style={styles.cardBody}>
              <Text style={styles.kicker}>{t(PILLAR_KEY[item.pillar] ?? 'feed.pillar.quran')}</Text>
              <Text style={st.title} numberOfLines={3}>
                {text.title}
              </Text>
              <Text style={st.micro} numberOfLines={6}>
                {text.micro}
              </Text>

              <View style={styles.actions}>
                <Pressable
                  onPress={() => {
                    tap();
                    toggleLiked(item.id);
                  }}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isLiked }}
                >
                  <HeartGlyph color={isLiked ? colors.danger : colors.textSub} filled={isLiked} />
                </Pressable>
                <Pressable
                  onPress={() => {
                    tap();
                    toggleSaved(item.id);
                  }}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSaved }}
                >
                  <SaveGlyph color={isSaved ? colors.primary : colors.textSub} filled={isSaved} />
                </Pressable>
                <Pressable onPress={() => share(item)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('feed.share')}>
                  <ShareGlyph color={colors.textSub} />
                </Pressable>
                <View style={styles.flex} />
                <Pressable
                  onPress={() => {
                    tap();
                    setOpen(item);
                  }}
                  hitSlop={10}
                  accessibilityRole="button"
                >
                  <Text style={styles.readLink}>{t('feed.readFull')}</Text>
                </Pressable>
              </View>
            </View>
          </View>
          {index === 0 && <Text style={styles.hint}>{t('feed.swipeHint')}</Text>}
        </View>
      );
    },
    [styles, latin, lang, box.h, cardW, imageH, liked, saved, t, tap, toggleLiked, toggleSaved, share, colors],
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Text style={styles.screenTitle}>{t('tab.feed')}</Text>
      <View style={styles.flex} onLayout={onLayout}>
        {box.h > 0 && (
          <FlatList
            data={stories}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
            keyExtractor={(s) => s.id}
            renderItem={renderItem}
            extraData={[liked, saved]}
            pagingEnabled
            decelerationRate="fast"
            showsVerticalScrollIndicator={false}
            getItemLayout={(_, i) => ({ length: box.h, offset: box.h * i, index: i })}
            windowSize={3}
            initialNumToRender={2}
            maxToRenderPerBatch={2}
          />
        )}
      </View>
      <StoryArticle story={open} onClose={() => setOpen(null)} />
    </View>
  );
}

function HeartGlyph({ color, filled }: { color: string; filled: boolean }) {
  return (
    <Svg width={25} height={25} viewBox="0 0 24 24">
      <Path
        d="M12 20.3s-7.6-4.6-7.6-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.6 2.5c0 5.6-7.6 10.2-7.6 10.2Z"
        stroke={color}
        strokeWidth={1.9}
        strokeLinejoin="round"
        fill={filled ? color : 'none'}
      />
    </Svg>
  );
}

function SaveGlyph({ color, filled }: { color: string; filled: boolean }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24">
      <Path
        d="M6.5 3.8h11v16.6L12 16.4l-5.5 4Z"
        stroke={color}
        strokeWidth={1.9}
        strokeLinejoin="round"
        fill={filled ? color : 'none'}
      />
    </Svg>
  );
}

/** The full story, opened over the feed. */
function StoryArticle({ story, onClose }: { story: FeedStory | null; onClose: () => void }) {
  const { colors, lang, t } = useTheme();
  const { width: winW } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors, lang, lang), [colors, lang]);
  const latin = useMemo(() => makeStyles(colors, lang, 'en'), [colors, lang]);
  const { text, translated } = story ? textFor(story, lang) : { text: null, translated: false };
  const st = translated ? styles : latin;
  return (
    <Modal visible={!!story} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      {story && text && (
        <View style={styles.articleRoot}>
          <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} showsVerticalScrollIndicator={false}>
            <Image source={imageFor(story)} style={{ width: winW, height: Math.round((winW * 2) / 3) }} resizeMode="cover" />
            <View style={styles.sheet}>
              <Text style={styles.kicker}>{t(PILLAR_KEY[story.pillar] ?? 'feed.pillar.quran')}</Text>
              <Text style={st.articleTitle}>{text.title}</Text>

              <View style={styles.shortBox}>
                <Text style={styles.shortPill}>{t('feed.inShort')}</Text>
                <Text style={st.shortText}>{text.micro}</Text>
              </View>

              {text.body.map((p, i) => (
                <Text key={i} style={st.para}>
                  {p}
                </Text>
              ))}

              {!!text.lesson && (
                <View style={styles.lessonBox}>
                  <Text style={styles.lessonLabel}>{t('feed.lesson')}</Text>
                  <Text style={st.lessonText}>{text.lesson}</Text>
                </View>
              )}

              <Text style={styles.sourcesLabel}>{t('feed.sources')}</Text>
              {story.sources.map((s, i) => {
                const url = 'url' in s ? (s as { url?: string }).url : undefined;
                const grade = 'grade' in s ? (s as { grade?: string }).grade : undefined;
                return (
                  <Pressable key={i} disabled={!url} onPress={() => url && Linking.openURL(url).catch(() => {})}>
                    <Text style={[styles.source, !!url && styles.sourceLink]}>
                      {s.label}
                      {grade ? <Text style={styles.sourceGrade}>{`  ${grade}`}</Text> : null}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <Pressable
            onPress={onClose}
            style={[styles.closeBtn, { top: insets.top + 10 }]}
            accessibilityRole="button"
            accessibilityLabel={t('feed.close')}
            hitSlop={10}
          >
            <Svg width={18} height={18} viewBox="0 0 24 24">
              <Path d="M6 6l12 12M18 6 6 18" stroke="#FBF7EC" strokeWidth={2.6} strokeLinecap="round" />
            </Svg>
          </Pressable>
        </View>
      )}
    </Modal>
  );
}

function ShareGlyph({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path
        d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12.5V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6.5"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

function makeStyles(colors: AppColors, lang: string, storyLang: string = 'en') {
  const f = fontsFor(lang);
  // Story text uses the faces of the language it is shown in: the reader's
  // language when a translation exists, the Latin faces for the English.
  const s = fontsFor(storyLang);
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    screenTitle: { fontFamily: f.display, fontSize: 30, lineHeight: 36, color: colors.text, paddingHorizontal: 20, paddingTop: 8 },
    page: { paddingHorizontal: PAGE_X, paddingVertical: PAGE_Y, justifyContent: 'center' },
    card: { backgroundColor: colors.surface, borderRadius: RADIUS.xl, overflow: 'hidden' },
    cardBody: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 18 },
    kicker: { fontFamily: f.semi, fontSize: 13, color: colors.primary, marginBottom: 6 },
    title: { fontFamily: s.display, fontSize: 25, lineHeight: 30, letterSpacing: -0.3, color: colors.text, marginBottom: 10 },
    micro: { fontFamily: s.body, fontSize: 16.5, lineHeight: 25, color: colors.textSub },
    actions: { flexDirection: 'row', alignItems: 'center', gap: 22, marginTop: 18 },
    readLink: { fontFamily: f.bold, fontSize: 16, color: colors.text, textDecorationLine: 'underline' },
    hint: { fontFamily: f.semi, fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: 12 },
    articleRoot: { flex: 1, backgroundColor: colors.bg },
    sheet: {
      marginTop: -24,
      borderTopLeftRadius: RADIUS.xl,
      borderTopRightRadius: RADIUS.xl,
      backgroundColor: colors.bg,
      paddingHorizontal: 22,
      paddingTop: 22,
    },
    articleTitle: { fontFamily: s.display, fontSize: 30, lineHeight: 35, color: colors.text, marginBottom: 16 },
    shortBox: { backgroundColor: colors.raised, borderRadius: RADIUS.lg, padding: 16, gap: 8, marginBottom: 18 },
    shortPill: {
      alignSelf: 'flex-start',
      overflow: 'hidden',
      backgroundColor: colors.primary,
      color: colors.onPrimary,
      fontFamily: f.bold,
      fontSize: 12,
      paddingHorizontal: 10,
      paddingVertical: 3,
      borderRadius: RADIUS.full,
    },
    shortText: { fontFamily: s.semi, fontSize: 16, lineHeight: 24, color: colors.text },
    para: { fontFamily: s.body, fontSize: 17, lineHeight: 28, color: colors.textSub, marginBottom: 16 },
    lessonBox: {
      borderLeftWidth: 3,
      borderLeftColor: colors.gold,
      paddingLeft: 14,
      paddingVertical: 4,
      marginTop: 4,
      marginBottom: 24,
    },
    lessonLabel: { fontFamily: f.bold, fontSize: 13, color: colors.gold, marginBottom: 4 },
    lessonText: { fontFamily: s.semi, fontSize: 17, lineHeight: 26, color: colors.text },
    sourcesLabel: { fontFamily: f.bold, fontSize: 13, color: colors.textMuted, marginBottom: 8 },
    source: { fontFamily: s.body, fontSize: 14, lineHeight: 21, color: colors.textSub, marginBottom: 8 },
    sourceLink: { textDecorationLine: 'underline' },
    sourceGrade: { color: colors.textMuted, textDecorationLine: 'none' },
    closeBtn: {
      position: 'absolute',
      left: 16,
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: 'rgba(10,19,16,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}
