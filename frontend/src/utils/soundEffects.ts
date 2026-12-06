/**
 * Lightweight Web Audio API chimes for match notifications.
 *
 * Uses synthesized tones scheduled directly on `AudioContext.currentTime` so
 * there are no external audio assets to load and no `setTimeout` delays that
 * browsers throttle in hidden tabs.
 */

/**
 * `move` is the turn chime when the player's orders are due, `turn` when they are not. The
 * rest match the sound events in `displayPrefs.SOUND_EVENTS`.
 */
export type AttentionChimeKind =
  | 'move'
  | 'turn'
  | 'vote'
  | 'dm'
  | 'public'
  | 'anon'
  | 'admin';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getOrCreateAudioContext(): AudioContext | null {
  if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
    return sharedAudioCtx;
  }
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  try {
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Creates or resumes the shared `AudioContext` during a user gesture so later
 * background-tab chimes are permitted by browser autoplay policies.
 */
export function unlockAudio(): boolean {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  return ctx.state === 'running';
}

/**
 * Registers one-time gesture listeners to unlock `AudioContext` on the player's
 * first interaction. Returns a cleanup function.
 */
export function setupAudioUnlock(): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleGesture = () => {
    const running = unlockAudio();
    if (running) {
      cleanup();
    }
  };

  const cleanup = () => {
    window.removeEventListener('pointerdown', handleGesture);
    window.removeEventListener('keydown', handleGesture);
  };

  window.addEventListener('pointerdown', handleGesture, { passive: true });
  window.addEventListener('keydown', handleGesture, { passive: true });
  return cleanup;
}

interface ChimeNote {
  /** Hz. */
  freq: number;
  /** Seconds after the chime starts. */
  at: number;
  /** Seconds the note rings. */
  dur: number;
  gain: number;
  wave: OscillatorType;
}

const note = (
  freq: number,
  at: number,
  dur: number,
  gain = 0.08,
  wave: OscillatorType = 'sine',
): ChimeNote => ({ freq, at, dur, gain, wave });

/**
 * Each kind differs in pitch, direction, timbre or number of notes, so a player can tell them
 * apart without looking. Every chime is quiet and ends within 400 ms.
 */
export const CHIMES: Record<AttentionChimeKind, readonly ChimeNote[]> = {
  // Your orders are due: a rising C major triad, the loudest chime
  move: [
    note(523.25, 0, 0.14, 0.12),
    note(659.25, 0.1, 0.14, 0.12),
    note(783.99, 0.2, 0.18, 0.12),
  ],
  // A phase resolved but you owe nothing: a soft major third (C5 -> E5)
  turn: [note(523.25, 0, 0.16, 0.07), note(659.25, 0.12, 0.22, 0.07)],
  // A phase-length vote opened: a perfect fourth (G4 -> C5)
  vote: [note(392.0, 0, 0.18, 0.1), note(523.25, 0.13, 0.25, 0.1)],
  // A signed private message: two quick high taps on the same note
  dm: [note(1046.5, 0, 0.08, 0.07), note(1046.5, 0.11, 0.12, 0.07)],
  // A signed public message: one soft bell
  public: [note(880.0, 0, 0.3, 0.06)],
  // An anonymous message: a low falling half step in a hollow triangle wave
  anon: [
    note(311.13, 0, 0.16, 0.1, 'triangle'),
    note(293.66, 0.15, 0.24, 0.1, 'triangle'),
  ],
  // A host action: a falling fourth (D4 -> A3) in a triangle wave
  admin: [
    note(293.66, 0, 0.14, 0.09, 'triangle'),
    note(220.0, 0.12, 0.26, 0.09, 'triangle'),
  ],
};

/** How long a chime rings, in seconds. */
export function chimeDuration(kind: AttentionChimeKind): number {
  return Math.max(...CHIMES[kind].map((n) => n.at + n.dur));
}

/** The audio-clock time the last scheduled chime ends, so chimes play one after another. */
let nextFreeTime = 0;
const CHIME_GAP_SECONDS = 0.06;

function scheduleTone(
  ctx: AudioContext,
  { freq, dur, gain: peakGain, wave }: ChimeNote,
  startTime: number,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(peakGain, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + dur + 0.01);
}

/**
 * Plays a short chime. No-ops gracefully when Web Audio is unavailable or blocked by autoplay
 * policy. A chime asked for while another is still ringing starts once it ends.
 */
export async function playAttentionChime(
  kind: AttentionChimeKind = 'turn',
): Promise<boolean> {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') return false;

    const start = Math.max(ctx.currentTime, nextFreeTime);
    for (const n of CHIMES[kind]) {
      scheduleTone(ctx, n, start + n.at);
    }
    nextFreeTime = start + chimeDuration(kind) + CHIME_GAP_SECONDS;
    return true;
  } catch {
    return false;
  }
}

/** Test-only helper to clear the cached singleton AudioContext. */
export function _resetAudioContextForTests(): void {
  sharedAudioCtx = null;
  nextFreeTime = 0;
}
