// ── Quran content service ────────────────────────────────────────────
// Talks directly to the free, public, no-key AlQuran Cloud API
// (https://alquran.cloud/api). Replaces the old Quran.com / Quran
// Foundation backend proxy — nothing is hardcoded, no server required.

import { ARABIC_EDITION, TRANSLITERATION_EDITION } from '../lib/translations';

const API_BASE = 'https://api.alquran.cloud/v1';
// Per-ayah recitation (Mishary Alafasy). Public, keyless CDN, addressed by
// zero-padded surah+ayah — e.g. Al-Baqarah 255 -> 002255.mp3
const AUDIO_BASE = 'https://everyayah.com/data/Alafasy_128kbps';

export interface SurahMeta {
  number: number;
  name: string; // Arabic name
  englishName: string; // e.g. "Al-Fatihah"
  englishNameTranslation: string; // "The Opening"
  numberOfAyahs: number;
  revelationType: string; // "Meccan" | "Medinan"
}

export interface SurahAyah {
  verseKey: string; // "2:255"
  numberInSurah: number;
  arabic: string;
  transliteration: string;
  translation: string;
  audioUrl: string;
}

function pad3(n: number) {
  return String(n).padStart(3, '0');
}

export function ayahAudioUrl(surah: number, ayah: number): string {
  return `${AUDIO_BASE}/${pad3(surah)}${pad3(ayah)}.mp3`;
}

/** Light cleanup for editions that embed footnote markers. */
function clean(text: string): string {
  return text
    .replace(/<sup[^>]*>.*?<\/sup>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function getJson(url: string, timeoutMs = 15000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json?.code !== 200 || !json?.data) throw new Error('Bad API response');
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

// The surah list never changes — cache it for the session.
let surahListCache: SurahMeta[] | null = null;

export async function getSurahList(): Promise<SurahMeta[]> {
  if (surahListCache) return surahListCache;
  const data = await getJson(`${API_BASE}/surah`);
  const list: SurahMeta[] = (data as any[]).map((s) => ({
    number: s.number,
    name: s.name,
    englishName: s.englishName,
    englishNameTranslation: s.englishNameTranslation,
    numberOfAyahs: s.numberOfAyahs,
    revelationType: s.revelationType,
  }));
  surahListCache = list;
  return list;
}

/**
 * Fetch one surah with Arabic + transliteration + the chosen translation in a
 * single request. Editions are matched by identifier (not array order) so the
 * mapping is robust even if the API reorders them.
 */
export async function getSurah(surahNumber: number, translationEdition: string): Promise<SurahAyah[]> {
  const safe = Math.max(1, Math.min(114, surahNumber));
  const editions = `${ARABIC_EDITION},${TRANSLITERATION_EDITION},${translationEdition}`;
  const data = await getJson(`${API_BASE}/surah/${safe}/editions/${editions}`);

  const byId: Record<string, any> = {};
  for (const ed of data as any[]) {
    byId[ed.edition?.identifier] = ed;
  }
  const arabicEd = byId[ARABIC_EDITION] ?? (data as any[])[0];
  const translitEd = byId[TRANSLITERATION_EDITION];
  const transEd = byId[translationEdition] ?? (data as any[])[(data as any[]).length - 1];

  const arabicAyahs: any[] = arabicEd?.ayahs ?? [];
  const translitAyahs: any[] = translitEd?.ayahs ?? [];
  const transAyahs: any[] = transEd?.ayahs ?? [];

  return arabicAyahs.map((a, i) => ({
    verseKey: `${safe}:${a.numberInSurah}`,
    numberInSurah: a.numberInSurah,
    arabic: a.text,
    transliteration: clean(translitAyahs[i]?.text ?? ''),
    translation: clean(transAyahs[i]?.text ?? ''),
    audioUrl: ayahAudioUrl(safe, a.numberInSurah),
  }));
}
