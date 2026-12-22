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
//   2. **Playback stopping when the app is backgrounded.** The audio mode turns
//      on background playback, and the playing ayah owns the lock-screen /
//      media-notification controls. On Android that is what starts
//      expo-audio's media foreground service; without it Android stops
//      background audio after about 3 minutes.
//
// Rate control lives here too, so a speed chosen in one screen applies in the
// other and survives a restart.
//
// Built on expo-audio (expo-av was removed in SDK 55). Each ayah is its own
// AudioPlayer: one playing, one buffering the next ayah.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer, type AudioStatus } from 'expo-audio';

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
 * Idempotent: the audio mode is global, so this only has to land once per
 * process, but every playback path calls it so no entry point can miss it.
 */
export async function ensureAudioMode(): Promise<void> {
  if (audioModeApplied) return;
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      // The whole point of the background fix.
      shouldPlayInBackground: true,
      // Recitation is the foreground activity while it plays; ducking it under
      // another app's audio would make it unintelligible. Lock-screen controls
      // also require a doNotMix mode.
      interruptionMode: 'doNotMix',
      shouldRouteThroughEarpiece: false,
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
  /** Shown on the lock screen / media notification. Defaults to "Quran <key>". */
  title?: string;
}

const RECITER = 'Mishary Alafasy';
/** A track that never becomes ready within this long counts as failed. */
const LOAD_TIMEOUT_MS = 20_000;

/** expo-audio puts a load error on the status object; the TS type omits it. */
function statusError(status: AudioStatus): string | null {
  return (status as AudioStatus & { error?: string | null }).error ?? null;
}

function makePlayer(url: string, rate: number): AudioPlayer {
  const player = createAudioPlayer({ uri: url }, { updateInterval: 250 });
  player.shouldCorrectPitch = true;
  player.setPlaybackRate(rate, 'high');
  return player;
}

function disposePlayer(player: AudioPlayer | null | undefined): void {
  if (!player) return;
  try {
    player.pause();
  } catch {}
  try {
    player.remove();
  } catch {}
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
  private current: AudioPlayer | null = null;
  private currentSub: { remove(): void } | null = null;
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  private currentIndex = -1;
  /** The next ayah, already buffering. `failed` is set if it errored while waiting. */
  private staged: {
    index: number;
    player: AudioPlayer;
    sub: { remove(): void };
    failed: boolean;
  } | null = null;
  private rate: number = DEFAULT_RECITE_RATE;
  /** Last playing state reported to the UI, so lock-screen play/pause can sync it. */
  private reportedPlaying = false;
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

  /** Applies to the playing ayah and the staged one, so speed never "snaps back". */
  async setRate(rate: number): Promise<void> {
    this.rate = rate;
    try {
      this.current?.setPlaybackRate(rate, 'high');
    } catch {}
    try {
      this.staged?.player.setPlaybackRate(rate, 'high');
    } catch {}
  }

  async playAt(index: number): Promise<void> {
    if (this.released || index < 0 || index >= this.tracks.length) return;
    const gen = ++this.gen;

    // Claim the lookahead first, so the handover plays an already-buffered ayah.
    let player: AudioPlayer | null = null;
    if (this.staged?.index === index && !this.staged.failed) {
      this.staged.sub.remove();
      player = this.staged.player;
      this.staged = null;
    }

    this.currentIndex = index;
    this.events.onTrack?.(index, this.tracks[index]);
    this.setPlaying(true);

    try {
      await ensureAudioMode();
      if (gen !== this.gen || this.released) {
        disposePlayer(player);
        return;
      }
      if (player) {
        player.setPlaybackRate(this.rate, 'high');
      } else {
        player = makePlayer(this.tracks[index].url, this.rate);
      }

      // Hand the lock-screen controls to the new ayah *before* removing the old
      // one. On Android those controls own the media foreground service, and
      // letting it stop between ayahs would mean restarting it from the
      // background, which Android 12+ can refuse.
      this.showOnLockScreen(player, this.tracks[index]);
      this.teardownCurrent(false);
      if (this.staged && this.staged.index !== index + 1) this.dropStaged();

      this.current = player;
      const playing = player;
      this.currentSub = playing.addListener('playbackStatusUpdate', (status) =>
        this.handleStatus(gen, index, playing, status),
      );
      this.armLoadTimeout(gen, index, playing);
      playing.play();
      this.stage(index + 1);
    } catch {
      if (player !== this.current) disposePlayer(player);
      if (gen !== this.gen) return;
      this.fail(index);
    }
  }

  async pause(): Promise<void> {
    if (!this.current) return;
    try {
      this.current.pause();
    } catch {}
    this.setPlaying(false);
  }

  async resume(): Promise<void> {
    if (!this.current) return;
    await ensureAudioMode();
    try {
      this.current.play();
    } catch {}
    this.setPlaying(true);
  }

  async stop(): Promise<void> {
    this.gen++;
    this.teardownCurrent(true);
    this.dropStaged();
    this.currentIndex = -1;
    this.setPlaying(false);
  }

  /** Unload everything. The instance is unusable afterwards. */
  async release(): Promise<void> {
    this.released = true;
    this.gen++;
    this.teardownCurrent(true);
    this.dropStaged();
  }

  // ── internals ──────────────────────────────────────────────────────

  private setPlaying(playing: boolean): void {
    this.reportedPlaying = playing;
    this.events.onPlayingChange?.(playing);
  }

  private handleStatus(gen: number, index: number, player: AudioPlayer, status: AudioStatus): void {
    if (gen !== this.gen || this.released || this.current !== player) return;

    if (statusError(status)) {
      this.fail(index);
      return;
    }
    if (status.isLoaded) this.clearLoadTimer();

    if (status.didJustFinish) {
      // Stop listening, but leave the finished ayah as `current`: playAt hands
      // the lock screen to the next ayah first and only then removes this one.
      this.clearLoadTimer();
      this.currentSub?.remove();
      this.currentSub = null;
      this.events.onTrackFinished?.(index, this.tracks[index]);

      const next = index + 1;
      if (next < this.tracks.length) {
        this.playAt(next);
      } else {
        this.teardownCurrent(true);
        this.currentIndex = -1;
        this.setPlaying(false);
        this.events.onQueueEnd?.();
      }
      return;
    }

    // Play/pause from the lock screen, a headset button or an incoming call
    // happens natively; mirror it so the in-app button stays truthful. Only
    // trust settled states: a loading or buffering ayah reports playing=false.
    if (status.isLoaded && !status.isBuffering && status.playing !== this.reportedPlaying) {
      this.setPlaying(status.playing);
    }
  }

  /** Stops listening to the current ayah. `clearLock` also drops lock-screen controls. */
  private teardownCurrent(clearLock: boolean): void {
    this.clearLoadTimer();
    this.currentSub?.remove();
    this.currentSub = null;
    const player = this.current;
    this.current = null;
    if (!player) return;
    if (clearLock) this.clearLockScreen(player);
    disposePlayer(player);
  }

  private fail(index: number): void {
    this.teardownCurrent(true);
    this.currentIndex = -1;
    this.setPlaying(false);
    this.events.onError?.(index);
  }

  private armLoadTimeout(gen: number, index: number, player: AudioPlayer): void {
    this.clearLoadTimer();
    this.loadTimer = setTimeout(() => {
      this.loadTimer = null;
      if (gen !== this.gen || this.current !== player || player.isLoaded) return;
      this.fail(index);
    }, LOAD_TIMEOUT_MS);
  }

  private clearLoadTimer(): void {
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
  }

  private showOnLockScreen(player: AudioPlayer, track: AyahTrack): void {
    try {
      player.setActiveForLockScreen(
        true,
        { title: track.title ?? `Quran ${track.key}`, artist: RECITER, albumTitle: 'DeenQuest' },
        { showSeekForward: false, showSeekBackward: false },
      );
    } catch {}
  }

  private clearLockScreen(player: AudioPlayer): void {
    try {
      player.clearLockScreenControls();
    } catch {}
  }

  /** Buffer one ayah ahead. A failure only costs the head start. */
  private stage(index: number): void {
    if (this.released || index < 0 || index >= this.tracks.length) return;
    if (this.staged?.index === index) return;
    this.dropStaged();
    try {
      const player = makePlayer(this.tracks[index].url, this.rate);
      const entry = { index, player, sub: { remove() {} }, failed: false };
      entry.sub = player.addListener('playbackStatusUpdate', (status) => {
        if (statusError(status)) entry.failed = true;
      });
      this.staged = entry;
    } catch {}
  }

  private dropStaged(): void {
    if (!this.staged) return;
    this.staged.sub.remove();
    disposePlayer(this.staged.player);
    this.staged = null;
  }
}
