// Story feed content.
//
// The full list (stories, translations, image paths) is hosted on GitHub
// Pages from the repo's docs/feed/v1, written by scripts/build-feed.mjs. A
// small starter set ships inside the app so the Feed works offline and on
// first launch. The last list that downloaded is kept in AsyncStorage, so a
// reader with no signal still sees everything they saw before.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useState } from 'react';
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

// ── Checking downloaded content ──────────────────────────────────────────
// The hosted list changes without an app update, so one malformed card must
// not take the Feed — or the app — down. Each card is checked and completed:
// a card without its basic text is dropped, optional parts get safe defaults,
// and a broken translation falls back to English instead of breaking the card.

const isStr = (v: unknown): v is string => typeof v === 'string';
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isStr) : []);

function cleanText(v: any): StoryText | null {
  if (!v || !isStr(v.title) || !isStr(v.micro)) return null;
  return { title: v.title, micro: v.micro, body: strList(v.body), lesson: isStr(v.lesson) ? v.lesson : '' };
}

function cleanStory(v: any): FeedStory | null {
  const text = cleanText(v);
  if (!text || !isStr(v.id) || !v.id) return null;
  const i18n: Record<string, StoryText> = {};
  if (v.i18n && typeof v.i18n === 'object') {
    for (const [lang, tr] of Object.entries(v.i18n)) {
      const clean = cleanText(tr);
      if (clean) i18n[lang] = clean;
    }
  }
  const sources: FeedSource[] = Array.isArray(v.sources)
    ? v.sources
      .filter((s: any) => s && isStr(s.label))
      .map((s: any) => ({
        label: s.label,
        ...(isStr(s.grade) ? { grade: s.grade } : {}),
        ...(isStr(s.url) ? { url: s.url } : {}),
      }))
    : [];
  return {
    ...text,
    id: v.id,
    pillar: isStr(v.pillar) ? v.pillar : '',
    i18n,
    sources,
    ...(isStr(v.image) ? { image: v.image } : {}),
  };
}

/** The usable stories in a downloaded or cached list, or null if it isn't one. */
export function cleanStoryList(x: unknown): FeedStory[] | null {
  const list = (x as { stories?: unknown })?.stories;
  if (!Array.isArray(list)) return null;
  const stories = list.map(cleanStory).filter((s): s is FeedStory => !!s);
  return stories.length ? stories : null;
}

/** Forget the downloaded list; the bundled starter set takes over until the next download. */
export function clearFeedCache(): Promise<void> {
  return AsyncStorage.removeItem(CACHE_KEY).catch(() => {});
}

async function readCache(): Promise<FeedStory[] | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    return raw ? cleanStoryList(JSON.parse(raw)) : null;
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
    const stories = cleanStoryList(await res.json());
    if (!stories) return null;
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ stories })).catch(() => {});
    return stories;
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

// ── Per-reader story state, kept on the phone ─────────────────────────────

export const LIKED_KEY = '@deenquest/feed_liked';
export const SAVED_KEY = '@deenquest/feed_saved';
/** Stories that have filled the screen once; the Feed opens on unseen ones. */
export const SEEN_KEY = '@deenquest/feed_seen';

export async function loadIdSet(key: string): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

/**
 * A set of story ids in AsyncStorage (likes, saves) with a toggle. It reloads
 * whenever its screen comes into focus, so a story saved in the Feed shows up
 * in Profile, and one removed in Profile is unsaved in the Feed.
 */
export function useIdSet(key: string) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadIdSet(key).then((s) => alive && setIds(s));
      return () => {
        alive = false;
      };
    }, [key]),
  );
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

// Seen ids are written often while scrolling, so they are kept in memory and
// stored after each change instead of being re-read every time.
let seenCache: Set<string> | null = null;
export async function markSeen(id: string): Promise<void> {
  if (!seenCache) seenCache = await loadIdSet(SEEN_KEY);
  if (seenCache.has(id)) return;
  seenCache.add(id);
  AsyncStorage.setItem(SEEN_KEY, JSON.stringify([...seenCache])).catch(() => {});
}

/** Stories whose title or text (reader's language or English) contains every word of the query. */
export function searchStories(stories: FeedStory[], query: string, lang: string): FeedStory[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return stories;
  return stories.filter((s) => {
    const tr = s.i18n?.[lang];
    const hay = [s.title, s.micro, s.body.join(' '), tr?.title, tr?.micro, tr?.body.join(' ')]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    return words.every((w) => hay.includes(w));
  });
}