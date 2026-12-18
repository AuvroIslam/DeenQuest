// "Saved stories" on the Profile screen: the Feed stories this reader saved,
// newest first. Tapping one opens the full story, where it can be unsaved.

import React, { useMemo, useState } from 'react';
import { Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { SAVED_KEY, useFeedStories, useIdSet, type FeedStory } from '../lib/feed';
import { StoryArticle, StoryRow } from '../screens/FeedScreen';
import { usePremiumGate } from './Paywall';

const PREVIEW = 5;

export function SavedStories({
  wrapStyle,
  headerStyle,
  titleStyle,
  emptyStyle,
  linkStyle,
}: {
  wrapStyle: StyleProp<ViewStyle>;
  headerStyle: StyleProp<ViewStyle>;
  titleStyle: StyleProp<TextStyle>;
  emptyStyle: StyleProp<TextStyle>;
  linkStyle: StyleProp<TextStyle>;
}) {
  const { t } = useTheme();
  const stories = useFeedStories();
  const [saved, toggleSaved] = useIdSet(SAVED_KEY);
  const [open, setOpen] = useState<FeedStory | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { request: openStory, paywall } = usePremiumGate(setOpen);

  // Saved ids are stored in the order they were saved; show the newest first.
  const list = useMemo(() => {
    const byId = new Map(stories.map((s) => [s.id, s]));
    return [...saved].reverse().map((id) => byId.get(id)).filter((s): s is FeedStory => !!s);
  }, [stories, saved]);
  const shown = showAll ? list : list.slice(0, PREVIEW);

  return (
    <View style={wrapStyle}>
      <View style={headerStyle}>
        <Text style={titleStyle}>{t('pr.savedStories')}</Text>
        {list.length > PREVIEW && (
          <Pressable hitSlop={8} onPress={() => setShowAll((v) => !v)}>
            <Text style={linkStyle}>{showAll ? t('pr.showLess') : t('pr.viewAll')}</Text>
          </Pressable>
        )}
      </View>
      {list.length === 0 ? (
        <Text style={emptyStyle}>{t('pr.noSavedStories')}</Text>
      ) : (
        <View style={{ paddingHorizontal: 4 }}>
          {shown.map((s) => (
            <StoryRow key={s.id} story={s} onPress={() => openStory(s)} />
          ))}
        </View>
      )}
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
