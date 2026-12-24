// Feed. Reels-style: one story card per screen, centred, so the previous and
// next cards only come into view while you swipe. Each card follows Upscroll:
// illustration, pillar, hook title, the micro story, then like / save / share
// and "Read full story", which opens the article over the feed.
//
// Content is bundled from the story desk by scripts/build-feed.mjs.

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
  TextInput,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type ListViewToken,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { usePremiumGate } from '../components/Paywall';
import { useTheme } from '../context/ThemeContext';
import {
  imageFor, LIKED_KEY, loadIdSet, markSeen, prefetchAround, SAVED_KEY, searchStories, SEEN_KEY, textFor,
  useFeedStories, useIdSet, type FeedStory,
} from '../lib/feed';
import type { StringKey } from '../lib/i18n';
import { type AppColors, FONTS, fontsFor, RADIUS, fitLines } from '../theme';

const PILLAR_KEY: Record<string, StringKey> = {
  quran: 'feed.pillar.quran',
  hadith: 'feed.pillar.hadith',
  seerah: 'feed.pillar.seerah',
  questions: 'feed.pillar.questions',
  why: 'feed.pillar.why',
};

const PAGE_X = 16;
const PAGE_Y = 14;
/** Room for the "swipe up" hint under the first card. */
const HINT_H = 30;
/**
 * The card is one screen tall, so its text can't grow without limit: past
 * 1.3× system text size the actions would be pushed off the card. The full
 * article (StoryArticle) still follows the system size uncapped.
 */
const CARD_FONT_CAP = 1.3;
// Line heights and fixed parts of the card body; they mirror makeStyles below.
const TITLE_LH = 30;
const MICRO_LH = 25;
const BODY_FIXED = 18 + 18 + 10 + 18 + 28; // padding, title gap, actions gap + row
const MICRO_MAX = 6;
const MICRO_MIN = 1;

/**
 * A Feed card sized to always fit its page. Short screens, iPhone apps on
 * iPad, and large system text all used to push like / save / "Read full
 * story" off the bottom of the card. The illustration keeps its full size;
 * the micro story shows only as many lines as still fit (and on a very short
 * page the title drops to two lines), so the action row stays on the card.
 */
function FeedCardBody({
  maxH, cardW, imageH, image, title, micro, styles, st, children,
}: {
  maxH: number;
  cardW: number;
  imageH: number;
  image: ReturnType<typeof imageFor>;
  title: string;
  micro: string;
  styles: ReturnType<typeof makeStyles>;
  st: ReturnType<typeof makeStyles>;
  children: React.ReactNode;
}) {
  const { fontScale } = useWindowDimensions();
  const fs = Math.min(Math.max(fontScale, 1), CARD_FONT_CAP);
  // Assume the longest title until the real line count is known.
  const [titleLines, setTitleLines] = useState(3);
  // Height left under the full-size image for title + micro story.
  const room = maxH - imageH - BODY_FIXED;
  const titleMax = room >= (3 * TITLE_LH + MICRO_LH) * fs ? 3 : 2;
  const shownTitle = Math.min(titleLines, titleMax);
  const textRoom = room - shownTitle * TITLE_LH * fs;
  const microLines = Math.max(MICRO_MIN, Math.min(MICRO_MAX, Math.floor(textRoom / (MICRO_LH * fs))));
  return (
    <View style={[styles.card, { maxHeight: maxH }]}>
      <Image
        source={image}
        style={{ width: cardW, height: imageH }}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
      />
      <View style={styles.cardBody}>
        <Text
          style={st.title}
          numberOfLines={titleMax}
          maxFontSizeMultiplier={CARD_FONT_CAP}
          onTextLayout={(e) => {
            const n = Math.min(3, e.nativeEvent.lines.length);
            if (n > 0 && n !== titleLines) setTitleLines(n);
          }}
        >
          {title}
        </Text>
        <Text style={st.micro} numberOfLines={microLines} maxFontSizeMultiplier={CARD_FONT_CAP}>
          {micro}
        </Text>
        {children}
      </View>
    </View>
  );
}

/** The last page of the Feed: everything unseen has been seen. */
const END_ID = '__end';
type FeedItem = FeedStory | { id: typeof END_ID };
const isEnd = (item: FeedItem): item is { id: typeof END_ID } => item.id === END_ID;

export default function FeedScreen() {
  const { colors, lang, t, hapticsEnabled } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors, lang, lang), [colors, lang]);
  // English fallback text keeps the Latin faces even when the UI is in another script.
  const latin = useMemo(() => makeStyles(colors, lang, 'en'), [colors, lang]);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [open, setOpen] = useState<FeedStory | null>(null);
  const [searching, setSearching] = useState(false);
  // Reading the full story needs Premium; the cards stay free.
  const { request: openStory, paywall } = usePremiumGate(setOpen);
  const [liked, toggleLiked] = useIdSet(LIKED_KEY);
  const [saved, toggleSaved] = useIdSet(SAVED_KEY);
  const stories = useFeedStories();

  // Stories seen before this visit, read once. The list is built from this
  // snapshot, so it never reshuffles while the reader is scrolling; stories
  // seen now are recorded and drop out next time.
  const [seenBefore, setSeenBefore] = useState<Set<string> | null>(null);
  const [showSeen, setShowSeen] = useState(false);
  useEffect(() => {
    loadIdSet(SEEN_KEY).then(setSeenBefore);
  }, []);
  const items = useMemo<FeedItem[]>(() => {
    const seen = seenBefore ?? new Set<string>();
    const unseen = stories.filter((s) => !seen.has(s.id));
    const again = showSeen ? stories.filter((s) => seen.has(s.id)) : [];
    return [...unseen, ...again, { id: END_ID }];
  }, [stories, seenBefore, showSeen]);
  const seenCount = seenBefore?.size ?? 0;

  const [index, setIndex] = useState(0);
  const onViewable = useRef(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems[0];
    if (first?.index != null) setIndex(first.index);
    const item = first?.item as FeedItem | undefined;
    if (item && !isEnd(item)) markSeen(item.id);
  }).current;
  useEffect(() => prefetchAround(items.filter((i): i is FeedStory => !isEnd(i)), index), [items, index]);

  const onLayout = (e: LayoutChangeEvent) => {
    // Exact height, never rounded: paging snaps by the list's real height, so a
    // rounded page height drifted a fraction of a point per card and, a few
    // dozen cards in, left the card half off-screen with its buttons cut off.
    const { width, height } = e.nativeEvent.layout;
    setBox({ w: Math.round(width), h: height });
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
    ({ item, index }: { item: FeedItem; index: number }) => {
      if (isEnd(item)) {
        return (
          <View style={[styles.page, { height: box.h }]}>
            <View style={styles.endCard}>
              <Text style={styles.endTitle}>{t('feed.caughtUpTitle')}</Text>
              <Text style={styles.endBody}>{t('feed.caughtUpBody')}</Text>
              {!showSeen && seenCount > 0 && (
                <Pressable
                  onPress={() => {
                    tap();
                    setShowSeen(true);
                  }}
                  style={({ pressed }) => [styles.endBtn, pressed && { opacity: 0.85 }]}
                  accessibilityRole="button"
                >
                  <Text style={styles.endBtnText}>{t('feed.readAgain')}</Text>
                </Pressable>
              )}
            </View>
          </View>
        );
      }
      const { text, translated } = textFor(item, lang);
      const st = translated ? styles : latin;
      const isLiked = liked.has(item.id);
      const isSaved = saved.has(item.id);
      const cardMaxH = box.h - PAGE_Y * 2 - (index === 0 ? HINT_H : 0);
      return (
        <View style={[styles.page, { height: box.h }]}>
          <FeedCardBody
            key={item.id}
            maxH={cardMaxH}
            cardW={cardW}
            imageH={imageH}
            image={imageFor(item)}
            title={text.title}
            micro={text.micro}
            styles={styles}
            st={st}
          >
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
              accessibilityLabel={t('feed.save')}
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
                openStory(item);
              }}
              hitSlop={10}
              accessibilityRole="button"
            >
              <Text style={styles.readLink} maxFontSizeMultiplier={CARD_FONT_CAP}>{t('feed.readFull')}</Text>
            </Pressable>
          </View>
          </FeedCardBody>
          {index === 0 && <Text style={styles.hint} maxFontSizeMultiplier={CARD_FONT_CAP}>{t('feed.swipeHint')}</Text>}
        </View>
      );
    },
    [styles, latin, lang, box.h, cardW, imageH, liked, saved, t, tap, toggleLiked, toggleSaved, share, colors, showSeen, seenCount, openStory],
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.screenTitle}>{t('tab.feed')}</Text>
        <Pressable
          onPress={() => {
            tap();
            setSearching(true);
          }}
          style={({ pressed }) => [styles.searchBtn, pressed && { opacity: 0.8 }]}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('feed.search')}
        >
          <SearchGlyph color={colors.text} />
        </Pressable>
      </View>
      <View style={styles.flex} onLayout={onLayout}>
        {box.h > 0 && seenBefore && (
          <FlatList
            data={items}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
            keyExtractor={(s) => s.id}
            renderItem={renderItem}
            extraData={[liked, saved, showSeen]}
            snapToInterval={box.h}
            snapToAlignment="start"
            disableIntervalMomentum
            decelerationRate="fast"
            showsVerticalScrollIndicator={false}
            getItemLayout={(_, i) => ({ length: box.h, offset: box.h * i, index: i })}
            windowSize={3}
            initialNumToRender={2}
            maxToRenderPerBatch={2}
          />
        )}
      </View>
      <StorySearch
        visible={searching}
        stories={stories}
        onClose={() => setSearching(false)}
        onOpen={(s) => {
          setSearching(false);
          openStory(s);
        }}
      />
      {paywall}
      <StoryArticle
        story={open}
        onClose={() => setOpen(null)}
        saved={!!open && saved.has(open.id)}
        onToggleSave={() => open && toggleSaved(open.id)}
      />
    </View>
  );
}

/** Full-screen search over every story's title and text, in the reader's language and English. */
function StorySearch({
  visible,
  stories,
  onClose,
  onOpen,
}: {
  visible: boolean;
  stories: FeedStory[];
  onClose: () => void;
  onOpen: (s: FeedStory) => void;
}) {
  const { colors, lang, t } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors, lang, lang), [colors, lang]);
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchStories(stories, query, lang), [stories, query, lang]);
  useEffect(() => {
    if (!visible) setQuery('');
  }, [visible]);
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
        <View style={styles.searchBar}>
          <SearchGlyph color={colors.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('feed.searchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            style={styles.searchInput}
            autoFocus
            returnKeyType="search"
          />
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('feed.close')}>
            <Text style={styles.searchCancel}>{t('common.cancel')}</Text>
          </Pressable>
        </View>
        <FlatList
          data={results}
          keyExtractor={(s) => s.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24 }}
          ListEmptyComponent={<Text style={styles.searchEmpty}>{t('feed.noResults')}</Text>}
          renderItem={({ item }) => <StoryRow story={item} onPress={() => onOpen(item)} />}
        />
      </View>
    </Modal>
  );
}

/** One story as a list row: thumbnail, pillar and title. Used by search and Profile. */
export function StoryRow({ story, onPress }: { story: FeedStory; onPress: () => void }) {
  const { colors, lang, t } = useTheme();
  const { text, translated } = textFor(story, lang);
  const styles = useMemo(() => makeStyles(colors, lang, translated ? lang : 'en'), [colors, lang, translated]);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]} accessibilityRole="button">
      <Image source={imageFor(story)} style={styles.rowImage} resizeMode="cover" />
      <View style={styles.flex}>
        <Text style={styles.rowKicker}>{t(PILLAR_KEY[story.pillar] ?? 'feed.pillar.quran')}</Text>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {text.title}
        </Text>
      </View>
    </Pressable>
  );
}

function SearchGlyph({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM15.3 15.3 20 20" stroke={color} strokeWidth={2.1} strokeLinecap="round" fill="none" />
    </Svg>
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

/** The full story, opened over the feed (and from search and Profile). */
export function StoryArticle({
  story,
  onClose,
  saved,
  onToggleSave,
}: {
  story: FeedStory | null;
  onClose: () => void;
  saved?: boolean;
  onToggleSave?: () => void;
}) {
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
          {onToggleSave && (
            <Pressable
              onPress={onToggleSave}
              style={[styles.closeBtn, styles.saveBtn, { top: insets.top + 10 }]}
              accessibilityRole="button"
              accessibilityLabel={t('feed.save')}
              accessibilityState={{ selected: !!saved }}
              hitSlop={10}
            >
              <SaveGlyph color="#FBF7EC" filled={!!saved} />
            </Pressable>
          )}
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
  return StyleSheet.create(fitLines({
    root: { flex: 1, backgroundColor: colors.bg },
    flex: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 8 },
    screenTitle: { fontFamily: f.display, fontSize: 30, lineHeight: 36, color: colors.text },
    searchBtn: { width: 44, height: 44, borderRadius: RADIUS.full, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
    endCard: { backgroundColor: colors.surface, borderRadius: RADIUS.xl, padding: 28, alignItems: 'center', gap: 12 },
    endTitle: { fontFamily: f.display, fontSize: 26, lineHeight: 32, color: colors.text, textAlign: 'center' },
    endBody: { fontFamily: f.body, fontSize: 16, lineHeight: 24, color: colors.textSub, textAlign: 'center' },
    endBtn: { marginTop: 8, height: 48, paddingHorizontal: 24, borderRadius: RADIUS.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
    endBtnText: { fontFamily: f.bold, fontSize: 15, color: colors.onPrimary },
    searchBar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 14, height: 50, borderRadius: RADIUS.full, backgroundColor: colors.surface },
    searchInput: { flex: 1, fontFamily: f.body, fontSize: 16, color: colors.text, paddingVertical: 0 },
    searchCancel: { fontFamily: f.semi, fontSize: 15, color: colors.primary },
    searchEmpty: { fontFamily: f.body, fontSize: 15, color: colors.textMuted, textAlign: 'center', marginTop: 40 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 },
    rowImage: { width: 64, height: 64, borderRadius: RADIUS.md, backgroundColor: colors.raised },
    rowKicker: { fontFamily: f.semi, fontSize: 12, color: colors.primary, marginBottom: 2 },
    rowTitle: { fontFamily: s.displayBold, fontSize: 16, lineHeight: 21, color: colors.text },
    saveBtn: { left: undefined, right: 16 },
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
  }));
}
