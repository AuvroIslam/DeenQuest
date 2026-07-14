// ── Core shared types ────────────────────────────────────────────────
// The release app has three features: Quran Finish (daily reading),
// the Quran reader, and Salah (prayer times). No learning / mood / AI.

export type TimePerDay = 3 | 5 | 10;

/** How many ayahs a session serves for each daily-time plan. */
export const AYAHS_PER_SESSION: Record<TimePerDay, number> = {
  3: 8,
  5: 12,
  10: 20,
};

export interface QuranProgress {
  surahNumber: number;
  ayahNumber: number;
}

export interface Bookmark {
  id: string;
  verseKey: string; // "2:255"
  surahName: string;
  arabic: string;
  translation: string;
  createdAt: string;
  collectionName?: string;
}
