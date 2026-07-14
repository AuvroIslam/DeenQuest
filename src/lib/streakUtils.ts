// ── Streak logic (simple, no recovery tasks) ─────────────────────────
// A streak is consecutive days with a completed reading session. Miss a full
// day and it breaks. `done_today` means today's session is already done.

export type StreakState = 'done_today' | 'alive' | 'broken';

function toDateOnly(d: Date): string {
  return d.toISOString().split('T')[0];
}

function diffDays(aISO: string, bISO: string): number {
  return Math.floor((new Date(aISO).getTime() - new Date(bISO).getTime()) / 86400000);
}

/**
 * @param lastSessionDate YYYY-MM-DD of the last completed session (or null).
 * - done_today: last session was today.
 * - alive: last session was yesterday — read today to keep the streak.
 * - broken: no session yet, or a full day was missed.
 */
export function getStreakState(lastSessionDate: string | null | undefined): StreakState {
  if (!lastSessionDate) return 'broken';
  const missed = diffDays(toDateOnly(new Date()), lastSessionDate);
  if (missed <= 0) return 'done_today';
  if (missed === 1) return 'alive';
  return 'broken';
}

/** The streak value to display — zero once broken. */
export function displayStreak(lastSessionDate: string | null | undefined, streak: number): number {
  return getStreakState(lastSessionDate) === 'broken' ? 0 : streak;
}
