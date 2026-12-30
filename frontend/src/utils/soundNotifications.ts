import type { Power, PressMessage } from '../types/diplomacy';
import type { DisplayPrefs, SoundEvent } from './displayPrefs';
import { type AttentionChimeKind, playAttentionChime } from './soundEffects';

/**
 * Decides whether a match event plays its chime: the player's sound settings, the tab's
 * visibility and a per-kind cooldown, so a burst (five press messages at once, a turn plus an
 * admin rollback) plays each kind at most once.
 */

export type SoundPrefs = Pick<
  DisplayPrefs,
  'soundNotifications' | 'soundEvents' | 'soundWhen'
>;

/** Which setting switches a chime on or off: both turn chimes follow the `turn` switch. */
export function soundEventFor(kind: AttentionChimeKind): SoundEvent {
  return kind === 'move' ? 'turn' : kind;
}

/** Whether the settings let a chime play, given whether the tab is hidden. */
export function isSoundAllowed(
  kind: AttentionChimeKind,
  prefs: SoundPrefs,
  tabHidden: boolean,
): boolean {
  if (!prefs.soundNotifications) return false;
  if (!prefs.soundEvents[soundEventFor(kind)]) return false;
  return prefs.soundWhen === 'always' || tabHidden;
}

/** Milliseconds of quiet a kind keeps after it plays. */
export const SOUND_COOLDOWN_MS = 2000;

/** Lets each kind through at most once per `cooldownMs`. */
export function createSoundThrottle(
  cooldownMs = SOUND_COOLDOWN_MS,
  now: () => number = () => Date.now(),
) {
  const lastPlayed = new Map<AttentionChimeKind, number>();
  return {
    /** True, and starts the cooldown, when the kind may play now. */
    take(kind: AttentionChimeKind): boolean {
      const t = now();
      const last = lastPlayed.get(kind);
      if (last !== undefined && t - last < cooldownMs) return false;
      lastPlayed.set(kind, t);
      return true;
    },
    reset(): void {
      lastPlayed.clear();
    },
  };
}

const throttle = createSoundThrottle();

function tabIsHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden;
}

/** Plays a match event's chime if the settings allow it and its kind is not cooling down. */
export function playSoundNotification(
  kind: AttentionChimeKind,
  prefs: SoundPrefs,
): boolean {
  if (!isSoundAllowed(kind, prefs, tabIsHidden())) return false;
  if (!throttle.take(kind)) return false;
  void playAttentionChime(kind);
  return true;
}

/** For tests. */
export function _resetSoundThrottleForTests(): void {
  throttle.reset();
}

export type PressSoundKind = 'dm' | 'public' | 'anon';

/**
 * The sound for a press message, decided only from the copy this viewer was sent. An unsigned
 * message is always `anon`, so the sound never hints at who wrote it. Returns null for the
 * viewer's own message: only its author's copy names them as sender.
 */
export function classifyPressSound(
  message: Pick<
    PressMessage,
    'sender' | 'anonymous' | 'recipients' | 'event_kind'
  >,
  viewerPower: Power | null,
): PressSoundKind | null {
  if (message.event_kind) return null;
  if (viewerPower !== null && message.sender === viewerPower) return null;
  if (message.sender === null || message.anonymous) return 'anon';
  return message.recipients.length > 0 ? 'dm' : 'public';
}

/** The kinds a batch of press calls for, each once, in a fixed order. */
export function pressSoundsFor(
  messages: readonly Pick<
    PressMessage,
    'sender' | 'anonymous' | 'recipients' | 'event_kind'
  >[],
  viewerPower: Power | null,
): PressSoundKind[] {
  const kinds = new Set<PressSoundKind>();
  for (const message of messages) {
    const kind = classifyPressSound(message, viewerPower);
    if (kind) kinds.add(kind);
  }
  return (['dm', 'anon', 'public'] as const).filter((k) => kinds.has(k));
}
