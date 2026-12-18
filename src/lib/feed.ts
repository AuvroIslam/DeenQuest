// Story feed content.
//
// The full list (stories, translations, image paths) is hosted on GitHub
// Pages from the repo's docs/feed/v1, written by scripts/build-feed.mjs. A
// small starter set ships inside the app so the Feed works offline and on
// first launch. The last list that downloaded is kept in AsyncStorage, so a
// reader with no signal still sees everything they saw before.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Image, type ImageSourcePropType } from 'react-native';
import { FEED_IMAGES } from '../data/feed/images';
import STARTER from '../data/feed/stories.json';

export const FEED_BASE = 'https://auvroislam.github.io/DeenQuest/feed/v1/';
const CACHE_KEY = '@deenquest/feed_cache_v1';
const FETCH_TIMEOUT_MS = 10000;

export type StoryText = { title: string; micro: string; body: string[]; lesson: string };
export type FeedSource = { label: string; grade?: string; url?: string };
export interface FeedStory extends StoryText {
  id: string;
  pillar: string;
  i18n: Record<string, StoryText | undefined>;
  sources: FeedSource[];
  /** Path relative to FEED_BASE; missing for bundled starter stories. */
  image?: string;
}

const STARTER_STORIES = STARTER as unknown as FeedStory[];

function isStoryList(x: unknown): x is { stories: FeedStory[] } {
  const s = (x as { stories?: unknown })?.stories;
  return Array.isArray(s) && s.every((v) => v && typeof v.id === 'string' && typeof v.title === 'string');
}

async function readCache(): Promise<FeedStory[] | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return isStoryList(parsed) ? parsed.stories : null;
  } catch {
    return null;
  }
}

async function download(): Promise<FeedStory[] | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${FEED_BASE}stories.json`, { signal: ctrl.signal });
    if (!res.ok) return null;
    const json = await res.json();
    if (!isStoryList(json)) return null;
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify(json)).catch(() => {});
    return json.stories;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Bundled stories first, then the cached list, then the fresh download. */
export function useFeedStories(): FeedStory[] {
  const [stories, setStories] = useState<FeedStory[]>(STARTER_STORIES);
  useEffect(() => {
    let alive = true;
    readCache().then((cached) => {
      if (alive && cached?.length) setStories(cached);
    });
    download().then((fresh) => {
      if (alive && fresh?.length) setStories(fresh);
    });
    return () => {
      alive = false;
    };
  }, []);
  return stories;
}

/** The bundled image when the story ships in the app, else the hosted one. */
export function imageFor(story: FeedStory): ImageSourcePropType {
  const local = FEED_IMAGES[story.id];
  if (local) return local;
  return { uri: `${FEED_BASE}${story.image ?? `images/${story.id}.jpg`}` };
}

/** Warm the image cache for the stories just ahead of the reader. */
export function prefetchAround(stories: FeedStory[], index: number, ahead = 3): void {
  for (let i = index + 1; i <= index + ahead && i < stories.length; i++) {
    const s = stories[i];
    if (FEED_IMAGES[s.id]) continue;
    Image.prefetch(`${FEED_BASE}${s.image ?? `images/${s.id}.jpg`}`).catch(() => {});
  }
}

/** The story in the reader's language when a translation exists, else the English. */
export function textFor(s: FeedStory, lang: string): { text: StoryText; translated: boolean } {
  const tr = s.i18n?.[lang];
  return tr ? { text: tr, translated: true } : { text: s, translated: false };
}
