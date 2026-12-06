// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PressMessage } from '../types/diplomacy';
import { DEFAULT_DISPLAY_PREFS } from './displayPrefs';
import * as soundEffects from './soundEffects';
import {
  _resetSoundThrottleForTests,
  classifyPressSound,
  createSoundThrottle,
  isSoundAllowed,
  playSoundNotification,
  pressSoundsFor,
  type SoundPrefs,
} from './soundNotifications';

type Copy = Pick<PressMessage, 'sender' | 'anonymous' | 'recipients'>;

const PREFS: SoundPrefs = {
  soundNotifications: true,
  soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
  soundWhen: 'background',
};

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
}

describe('classifyPressSound', () => {
  it('reads dm, public and anon from the viewer copy alone', () => {
    const dm: Copy = {
      sender: 'ENGLAND',
      anonymous: false,
      recipients: ['FRANCE'],
    };
    const pub: Copy = { sender: 'ENGLAND', anonymous: false, recipients: [] };
    const anonPublic: Copy = { sender: null, anonymous: true, recipients: [] };
    // A hidden author's group-thread copy lists the whole thread
    const anonThread: Copy = {
      sender: null,
      anonymous: true,
      recipients: ['ENGLAND', 'FRANCE', 'GERMANY'],
    };
    expect(classifyPressSound(dm, 'FRANCE')).toBe('dm');
    expect(classifyPressSound(pub, 'FRANCE')).toBe('public');
    expect(classifyPressSound(anonPublic, 'FRANCE')).toBe('anon');
    expect(classifyPressSound(anonThread, 'FRANCE')).toBe('anon');
  });

  it('never plays a signed sound for a message marked anonymous', () => {
    // After the game the author is revealed, but the message stays anonymous
    const revealed: Copy = {
      sender: 'ENGLAND',
      anonymous: true,
      recipients: ['FRANCE', 'GERMANY'],
    };
    expect(classifyPressSound(revealed, 'FRANCE')).toBe('anon');
  });

  it('stays silent for the viewer own message, signed or anonymous', () => {
    const ownAnon: Copy = { sender: 'FRANCE', anonymous: true, recipients: [] };
    const ownDm: Copy = {
      sender: 'FRANCE',
      anonymous: false,
      recipients: ['ENGLAND'],
    };
    expect(classifyPressSound(ownAnon, 'FRANCE')).toBeNull();
    expect(classifyPressSound(ownDm, 'FRANCE')).toBeNull();
  });

  it('gives a spectator the anon sound for an unsigned public message', () => {
    const anonPublic: Copy = { sender: null, anonymous: true, recipients: [] };
    expect(classifyPressSound(anonPublic, null)).toBe('anon');
    expect(
      classifyPressSound(
        { sender: 'ITALY', anonymous: false, recipients: [] },
        null,
      ),
    ).toBe('public');
  });

  it('coalesces a burst into one sound per kind', () => {
    const burst: Copy[] = [
      { sender: 'ENGLAND', anonymous: false, recipients: [] },
      { sender: 'ITALY', anonymous: false, recipients: [] },
      { sender: null, anonymous: true, recipients: [] },
      { sender: 'GERMANY', anonymous: false, recipients: ['FRANCE'] },
      { sender: 'FRANCE', anonymous: false, recipients: [] },
    ];
    expect(pressSoundsFor(burst, 'FRANCE')).toEqual(['dm', 'anon', 'public']);
    expect(pressSoundsFor([burst[4]], 'FRANCE')).toEqual([]);
  });
});

describe('isSoundAllowed', () => {
  it('follows the master switch, the event switch and the tab choice', () => {
    expect(isSoundAllowed('dm', PREFS, true)).toBe(true);
    expect(isSoundAllowed('dm', PREFS, false)).toBe(false);
    expect(isSoundAllowed('dm', { ...PREFS, soundWhen: 'always' }, false)).toBe(
      true,
    );
    expect(
      isSoundAllowed('dm', { ...PREFS, soundNotifications: false }, true),
    ).toBe(false);
    const noTurn = {
      ...PREFS,
      soundEvents: { ...PREFS.soundEvents, turn: false },
    };
    // Both turn chimes follow the one turn switch
    expect(isSoundAllowed('turn', noTurn, true)).toBe(false);
    expect(isSoundAllowed('move', noTurn, true)).toBe(false);
    expect(isSoundAllowed('admin', noTurn, true)).toBe(true);
  });
});

describe('createSoundThrottle', () => {
  it('lets each kind through once per cooldown, independently', () => {
    let t = 1000;
    const throttle = createSoundThrottle(2000, () => t);
    expect(throttle.take('dm')).toBe(true);
    expect(throttle.take('dm')).toBe(false);
    expect(throttle.take('admin')).toBe(true);
    t += 1999;
    expect(throttle.take('dm')).toBe(false);
    t += 1;
    expect(throttle.take('dm')).toBe(true);
  });
});

describe('playSoundNotification', () => {
  let chimeSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    _resetSoundThrottleForTests();
    chimeSpy = vi
      .spyOn(soundEffects, 'playAttentionChime')
      .mockResolvedValue(true);
    setDocumentHidden(true);
  });

  afterEach(() => {
    setDocumentHidden(false);
    vi.restoreAllMocks();
  });

  it('plays once for a burst of the same kind', () => {
    expect(playSoundNotification('public', PREFS)).toBe(true);
    expect(playSoundNotification('public', PREFS)).toBe(false);
    expect(playSoundNotification('turn', PREFS)).toBe(true);
    expect(chimeSpy.mock.calls).toEqual([['public'], ['turn']]);
  });

  it('plays in a visible tab with the default settings', () => {
    setDocumentHidden(false);
    const defaults: SoundPrefs = {
      soundNotifications: DEFAULT_DISPLAY_PREFS.soundNotifications,
      soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
      soundWhen: DEFAULT_DISPLAY_PREFS.soundWhen,
    };
    expect(playSoundNotification('public', defaults)).toBe(true);
    expect(chimeSpy).toHaveBeenCalledWith('public');
  });

  it('stays silent in a visible tab unless set to always', () => {
    setDocumentHidden(false);
    expect(playSoundNotification('dm', PREFS)).toBe(false);
    expect(chimeSpy).not.toHaveBeenCalled();
    expect(playSoundNotification('dm', { ...PREFS, soundWhen: 'always' })).toBe(
      true,
    );
  });
});
