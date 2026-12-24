import {
  doc, getDoc, setDoc, updateDoc,
  collection, query, getDocs, increment, deleteDoc, orderBy,
} from 'firebase/firestore';
import { db } from './firebase';
import type { TimePerDay, Bookmark, QuranProgress } from '../types';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  xp: number;
  streak: number;
  createdAt: string;
  lastActive: string;
  privacyAcceptedAt?: string;
  lastSessionDate?: string;
  timePerDay?: TimePerDay | null;
  quranProgress?: QuranProgress | null;
  sessionDate?: string;
  sessionsToday?: number;
  preferredTheme?: 'light' | 'dark';
  preferredTranslationId?: string;
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Shape written for a brand-new account (email or Google sign-up). */
export function newUserDoc(name: string, email: string) {
  return {
    name,
    email,
    // When this account accepted the privacy policy. Recorded at sign-up
    // because that is the only moment consent is actually given.
    privacyAcceptedAt: new Date().toISOString(),
    xp: 0,
    streak: 0,
    createdAt: new Date().toISOString(),
    lastActive: new Date().toISOString(),
    lastSessionDate: '',
    // No timePerDay here: the plan is saved separately (saveUserPlan) and can
    // land before this document is written, so creating it must not reset it.
    quranProgress: { surahNumber: 1, ayahNumber: 1 },
    sessionDate: '',
    sessionsToday: 0,
  };
}

/**
 * Shape written for a guest ("Continue without an account"). No name, no
 * email, and no consent record — nothing here identifies a person. Creating
 * an account later fills those in on the same document (`attachAccount`).
 */
export function newGuestDoc() {
  const { privacyAcceptedAt: _unused, ...rest } = newUserDoc('', '');
  return { ...rest, guest: true };
}

/**
 * A guest just created an account on the same uid: add the identity and the
 * consent record, keep every bit of progress.
 */
export async function attachAccount(uid: string, name: string, email: string) {
  await setDoc(doc(db, 'users', uid), {
    name,
    email,
    guest: false,
    privacyAcceptedAt: new Date().toISOString(),
    lastActive: new Date().toISOString(),
  }, { merge: true });
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as UserProfile) : null;
}

/**
 * Save the chosen daily-time plan and seed Quran progress at the start.
 *
 * Merges rather than updates: right after an Apple/Google sign-in this runs
 * while the profile document may not exist yet, and `updateDoc` would throw
 * (silently losing the plan the user picked in onboarding).
 */
export async function saveUserPlan(uid: string, timePerDay: TimePerDay) {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const hasProgress = snap.exists() && snap.data().quranProgress;
  await setDoc(ref, {
    timePerDay,
    lastActive: new Date().toISOString(),
    ...(hasProgress ? {} : { quranProgress: { surahNumber: 1, ayahNumber: 1 } }),
  }, { merge: true });
}

/** Change the daily-time plan without touching progress/streak. */
export async function updateUserPlan(uid: string, timePerDay: TimePerDay) {
  await setDoc(doc(db, 'users', uid), { timePerDay, lastActive: new Date().toISOString() }, { merge: true });
}

export async function updateQuranProgress(uid: string, surahNumber: number, ayahNumber: number) {
  await updateDoc(doc(db, 'users', uid), {
    quranProgress: { surahNumber, ayahNumber },
    lastActive: new Date().toISOString(),
  });
}

/**
 * Complete a daily reading session: advances Quran progress, bumps the streak
 * (consecutive days), awards XP, and updates today's session count — all at
 * once. Returns the resulting streak + session count for optimistic UI.
 */
export async function completeReadingSession(
  uid: string,
  opts: { nextSurah: number; nextAyah: number; xp?: number },
): Promise<{ streak: number; sessionsToday: number }> {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return { streak: 0, sessionsToday: 0 };
  const data = snap.data();
  const today = todayISO();
  const last: string = data.lastSessionDate ?? '';
  const current: number = data.streak ?? 0;

  let newStreak: number;
  if (last === today) {
    newStreak = current; // already counted today
  } else if (!last) {
    newStreak = 1;
  } else {
    const missed = Math.floor((new Date(today).getTime() - new Date(last).getTime()) / 86400000) - 1;
    newStreak = missed <= 0 ? current + 1 : 1;
  }

  const isToday = data.sessionDate === today;
  const sessionsToday = isToday ? (data.sessionsToday ?? 0) + 1 : 1;

  await updateDoc(ref, {
    xp: increment(opts.xp ?? 10),
    streak: newStreak,
    lastSessionDate: today,
    lastActive: new Date().toISOString(),
    quranProgress: { surahNumber: opts.nextSurah, ayahNumber: opts.nextAyah },
    sessionDate: today,
    sessionsToday,
  });
  return { streak: newStreak, sessionsToday };
}

export async function getDailySessionCount(uid: string): Promise<number> {
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) return 0;
  const data = snap.data();
  return data.sessionDate === todayISO() ? data.sessionsToday ?? 0 : 0;
}

export async function resetStreak(uid: string) {
  await updateDoc(doc(db, 'users', uid), { streak: 0 });
}

// ── Bookmarks (Firestore only — no external sync) ────────────────────
const bmDocId = (verseKey: string) => verseKey.replace(':', '_');

export async function toggleBookmark(
  uid: string,
  data: Omit<Bookmark, 'id' | 'createdAt'>,
): Promise<boolean> {
  const ref = doc(db, 'users', uid, 'bookmarks', bmDocId(data.verseKey));
  const snap = await getDoc(ref);
  if (snap.exists()) {
    await deleteDoc(ref);
    return false;
  }
  await setDoc(ref, { ...data, createdAt: new Date().toISOString() });
  return true;
}

export async function getBookmarks(uid: string): Promise<Bookmark[]> {
  const snap = await getDocs(
    query(collection(db, 'users', uid, 'bookmarks'), orderBy('createdAt', 'desc')),
  );
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as Bookmark));
}

export async function isBookmarked(uid: string, verseKey: string): Promise<boolean> {
  const snap = await getDoc(doc(db, 'users', uid, 'bookmarks', bmDocId(verseKey)));
  return snap.exists();
}

/**
 * Erase everything Firestore holds for a user: every bookmark, then the
 * profile document itself.
 *
 * Subcollections do not go with their parent — deleting the user document
 * would orphan the bookmarks underneath it, leaving data behind after an
 * account deletion. They are removed first, and the profile last, so a failure
 * part-way through leaves an account that can be signed into and retried
 * rather than a signed-out one with data stranded.
 */
export async function deleteAllUserData(uid: string): Promise<void> {
  const bookmarks = await getDocs(collection(db, 'users', uid, 'bookmarks'));
  await Promise.all(bookmarks.docs.map((d) => deleteDoc(d.ref)));
  await deleteDoc(doc(db, 'users', uid));
}

export async function updateUserPreferences(
  uid: string,
  prefs: { preferredTheme?: 'light' | 'dark'; preferredTranslationId?: string },
) {
  await updateDoc(doc(db, 'users', uid), prefs);
}
