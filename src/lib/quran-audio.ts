// ── Recitation playback ──────────────────────────────────────────────
// One queue player shared by the Quran reader and the daily reading session.
//
// It exists to fix two things the per-screen implementations got wrong:
//
//   1. **The gap between ayahs.** Each screen used to wait for an ayah to
//      finish, *then* start downloading the next one from EveryAyah. On a slow
//      connection that is a second or more of silence between every verse. The
//      next ayah is now fetched and decoded while the current one is still
//      playing, so the handover is a play() call on an already-buffered sound.
//
//   2. **Playback stopping when the app is backgrounded.** The audio mode left
//      `staysActiveInBackground` at its default (false), so Android tore the
//      player down the moment the activity stopped. Recitation should keep
//      going when the screen locks.
//
// Rate control lives here too, so a speed chosen in one screen applies in the
// other and survives a restart.

import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Audio,
  InterruptionModeAndroid,
  InterruptionModeIOS,
  type AVPlaybackStatus,
} from 'expo-av';

// 2× is the ceiling: iOS AVPlayer stops honouring pitch-corrected rates above
// it, and recitation is barely followable there anyway.
export const RECITE_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
export type ReciteRate = (typeof RECITE_RATES)[number];
export const DEFAULT_RECITE_RATE: ReciteRate = 1;

const RATE_KEY = '@deenquest/reciteRate';

/** "1×", "1.25×" — the label on the speed pill. */
export function formatRate(rate: number): string {
  return `${rate}×`;
}

export function nextRate(rate: number): ReciteRate {
  const i = RECITE_RATES.indexOf(rate as ReciteRate);
  return RECITE_RATES[(i + 1) % RECITE_RATES.length];
}

export async function loadReciteRate(): Promise<ReciteRate> {
  try {
    const raw = await AsyncStorage.getItem(RATE_KEY);
    const parsed = raw === null ? NaN : Number(raw);
    return (RECITE_RATES as readonly number[]).includes(parsed)
      ? (parsed as ReciteRate)
      : DEFAULT_RECITE_RATE;
  } catch {
    return DEFAULT_RECITE_RATE;
  }
}

export async function saveReciteRate(rate: ReciteRate): Promise<void> {
  await AsyncStorage.setItem(RATE_KEY, String(rate)).catch(() => {});
}

let audioModeApplied = false;

/**
 * Idempotent — expo-av's audio mode is global, so this only has to land once
 * per process, but every playback path calls it so no entry point can miss it.
 */
export async function ensureAudioMode(): Promise<void> {
  if (audioModeApplied) return;
  try {
    await Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      // The whole point of the background fix.
      staysActiveInBackground: true,
      // Recitation is the foreground activity while it plays; ducking it under
      // another app's audio would make it unintelligible.
      interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
      interruptionModeIOS: InterruptionModeIOS.DoNotMix,
      shouldDuckAndroid: false,
      playThroughEarpieceAndroid: false,
    });
    audioModeApplied = true;
  } catch {
    // A rejected audio mode is not fatal — playback still works, just with the
    // platform defaults. Leave the flag down so a later call can retry.
  }
}

export interface AyahTrack {
  /** Stable identity for the ayah, e.g. "2:255". */
  key: string;
  url: string;
}

export interface QueuePlayerEvents {
  /** A track became the current one. */
  onTrack?: (index: number, track: AyahTrack) => void;
  onPlayingChange?: (playing: boolean) => void;
  /** A track played all the way through — the hook for "mark as read". */
  onTrackFinished?: (index: number, track: AyahTrack) => void;
  /** The last track in the queue finished. */
  onQueueEnd?: () => void;
  /** A track could not be loaded or played. */
  onError?: (index: number) => void;
}

/**
 * Sequential ayah player with one-track lookahead.
 *
 * Every user-initiated transition bumps `gen`. Async work captures the value it
 * started under and bails when it no longer matches, which is what keeps rapid
 * taps from resurrecting a sound the user already moved past.
 */
export class AyahQueuePlayer {
  private tracks: AyahTrack[] = [];
  private current: Audio.Sound | null = null;
  private currentIndex = -1;
  private staged: { index: number; sound: Audio.Sound } | null = null;
  /** Which index the lookahead is *supposed* to hold right now. */
  private stagedWanted = -1;
  private rate: number = DEFAULT_RECITE_RATE;
  private gen = 0;
  private released = false;

  constructor(private readonly events: QueuePlayerEvents = {}) {}

  setTracks(tracks: AyahTrack[]): void {
    const changed =
      tracks.length !== this.tracks.length ||
      tracks.some((t, i) => t.key !== this.tracks[i]?.key);
    this.tracks = tracks;
    // A different surah invalidates whatever we were holding for the old one.
    if (changed) this.dropStaged();
  }

  getIndex(): number {
    return this.currentIndex;
  }

  getRate(): number {
    return this.rate;
  }

  /** Applies to the playing sound and the staged one, so speed never "snaps back". */
  async setRate(rate: number): Promise<void> {
    this.rate = rate;
    await this.current?.setRateAsync(rate, true).catch(() => {});
    await this.staged?.sound.setRateAsync(rate, true).catch(() => {});
  }

  async playAt(index: number): Promise<void> {
    if (this.released || index < 0 || index >= this.tracks.length) return;
    const gen = ++this.gen;

    // Claim the lookahead before tearing anything down, otherwise the teardown
    // would unload the very sound that makes this handover gapless.
    let sound: Audio.Sound | null = null;
    if (this.staged?.index === index) {
      sound = this.staged.sound;
      this.staged = null;
      this.stagedWanted = -1;
    }

    await this.teardown();
    if (gen !== this.gen || this.released) {
      sound?.unloadAsync().catch(() => {});
      return;
    }

    this.currentIndex = index;
    this.events.onTrack?.(index, this.tracks[index]);
    this.events.onPlayingChange?.(true);

    try {
      await ensureAudioMode();
      if (sound) {
        await sound.setRateAsync(this.rate, true).catch(() => {});
        await sound.playFromPositionAsync(0);
      } else {
        const created = await Audio.Sound.createAsync(
          { uri: this.tracks[index].url },
          { shouldPlay: true, rate: this.rate, shouldCorrectPitch: true },
        );
        sound = created.sound;
      }

      if (gen !== this.gen || this.released) {
        sound.unloadAsync().catch(() => {});
        return;
      }

      this.current = sound;
      const playing = sound;
      playing.setOnPlaybackStatusUpdate((status) =>
        this.handleStatus(gen, index, playing, status),
      );
      this.stage(index + 1);
    } catch {
      sound?.unloadAsync().catch(() => {});
      if (gen !== this.gen) return;
      this.currentIndex = -1;
      this.events.onPlayingChange?.(false);
      this.events.onError?.(index);
    }
  }

  async pause(): Promise<void> {
    if (!this.current) return;
    await this.current.pauseAsync().catch(() => {});
    this.events.onPlayingChange?.(false);
  }

  async resume(): Promise<void> {
    if (!this.current) return;
    await ensureAudioMode();
    await this.current.playAsync().catch(() => {});
    this.events.onPlayingChange?.(true);
  }

  async stop(): Promise<void> {
    this.gen++;
    await this.teardown();
    this.currentIndex = -1;
    this.events.onPlayingChange?.(false);
  }

  /** Unload everything. The instance is unusable afterwards. */
  async release(): Promise<void> {
    this.released = true;
    this.gen++;
    await this.teardown();
  }

  // ── internals ──────────────────────────────────────────────────────

  private handleStatus(
    gen: number,
    index: number,
    sound: Audio.Sound,
    status: AVPlaybackStatus,
  ): void {
    if (gen !== this.gen || this.released || !status.isLoaded) return;
    if (!status.didJustFinish) return;

    sound.setOnPlaybackStatusUpdate(null);
    sound.unloadAsync().catch(() => {});
    if (this.current === sound) this.current = null;

    this.events.onTrackFinished?.(index, this.tracks[index]);

    const next = index + 1;
    if (next < this.tracks.length) {
      this.playAt(next);
    } else {
      this.currentIndex = -1;
      this.events.onPlayingChange?.(false);
      this.events.onQueueEnd?.();
    }
  }

  /**
   * Buffer one track ahead. Fire-and-forget on purpose: it runs alongside
   * playback, and a failure only costs us the head start.
   */
  private stage(index: number): void {
    if (this.released || index < 0 || index >= this.tracks.length) return;
    if (this.staged?.index === index) return;

    this.stagedWanted = index;
    Audio.Sound.createAsync(
      { uri: this.tracks[index].url },
      { shouldPlay: false, rate: this.rate, shouldCorrectPitch: true },
    )
      .then(({ sound }) => {
        // Guarded on relevance rather than generation: the queue advancing to
        // this very track is the case worth keeping the sound for.
        if (this.released || this.stagedWanted !== index) {
          sound.unloadAsync().catch(() => {});
          return;
        }
        this.dropStaged();
        this.staged = { index, sound };
      })
      .catch(() => {});
  }

  private dropStaged(): void {
    this.staged?.sound.unloadAsync().catch(() => {});
    this.staged = null;
    this.stagedWanted = -1;
  }

  private async teardown(): Promise<void> {
    const sound = this.current;
    this.current = null;
    if (sound) {
      sound.setOnPlaybackStatusUpdate(null);
      await sound.stopAsync().catch(() => {});
      await sound.unloadAsync().catch(() => {});
    }
    this.dropStaged();
  }
}
