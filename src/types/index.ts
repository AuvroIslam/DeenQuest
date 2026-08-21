// ── Core shared types ────────────────────────────────────────────────
// The release app has three features: Quran Finish (daily reading),
// the Quran reader, and Salah (prayer times). No learning / mood / AI.

export type TimePerDay = 5 | 10 | 15;

/** How many ayahs a session serves for each daily-time plan. */
/**
 * Plans used to be 3/5/10 minutes. Existing profiles still carry those values,
 * so map anything unrecognised onto the closest current plan — otherwise
 * AYAHS_PER_SESSION lookups return undefined and the session length is NaN.
 */
export const DEFAULT_TIME_PER_DAY: TimePerDay = 5;

export function normalizeTimePerDay(value: unknown): TimePerDay {
  const n = Number(value);
  if (n === 5 || n === 10 || n === 15) return n;
  if (n === 3) return 5;   // old "Light"
  return DEFAULT_TIME_PER_DAY;
}

export const AYAHS_PER_SESSION: Record<TimePerDay, number> = {
  5: 16,
  10: 24,
  15: 30,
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
