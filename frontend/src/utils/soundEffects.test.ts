// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _resetAudioContextForTests,
  type AttentionChimeKind,
  CHIMES,
  chimeDuration,
  playAttentionChime,
  setupAudioUnlock,
  unlockAudio,
} from './soundEffects';

function makeFakeAudioContext(initialState: AudioContextState = 'running') {
  const osc = {
    type: 'sine' as OscillatorType,
    frequency: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
  const gain = {
    gain: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
  };
  const ctx = {
    state: initialState,
    currentTime: 10,
    destination: {},
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    createOscillator: vi.fn(() => ({ ...osc })),
    createGain: vi.fn(() => ({ ...gain })),
  };
  return ctx;
}

function installFakeAudioContext(
  fakeCtx: ReturnType<typeof makeFakeAudioContext>,
) {
  const ctor = vi.fn();
  class FakeAudioContext {
    state = fakeCtx.state;
    currentTime = fakeCtx.currentTime;
    destination = fakeCtx.destination;
    createOscillator = fakeCtx.createOscillator;
    createGain = fakeCtx.createGain;
    resume = vi.fn(async () => {
      this.state = 'running';
      await fakeCtx.resume();
    });
    constructor() {
      ctor();
    }
  }
  (window as unknown as { AudioContext: unknown }).AudioContext =
    FakeAudioContext;
  return ctor;
}

describe('soundEffects', () => {
  beforeEach(() => {
    _resetAudioContextForTests();
  });

  afterEach(() => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    vi.restoreAllMocks();
  });

  it('no-ops gracefully when AudioContext is unavailable', async () => {
    delete (window as unknown as { AudioContext?: unknown }).AudioContext;
    expect(unlockAudio()).toBe(false);
    expect(await playAttentionChime('turn')).toBe(false);
  });

  it('schedules two tones on AudioContext.currentTime for turn and vote chimes', async () => {
    const fakeCtx = makeFakeAudioContext('running');
    installFakeAudioContext(fakeCtx);

    expect(await playAttentionChime('turn')).toBe(true);
    expect(fakeCtx.createOscillator).toHaveBeenCalledTimes(2);
    expect(fakeCtx.createGain).toHaveBeenCalledTimes(2);

    fakeCtx.createOscillator.mockClear();
    expect(await playAttentionChime('vote')).toBe(true);
    expect(fakeCtx.createOscillator).toHaveBeenCalledTimes(2);
  });

  it('keeps every chime short and different from the others', () => {
    const kinds = Object.keys(CHIMES) as AttentionChimeKind[];
    const signatures = new Set(
      kinds.map((kind) =>
        CHIMES[kind].map((n) => `${n.freq}/${n.wave}/${n.at}`).join(','),
      ),
    );
    expect(signatures.size).toBe(kinds.length);
    for (const kind of kinds) {
      expect(chimeDuration(kind)).toBeLessThan(0.4);
      for (const n of CHIMES[kind]) expect(n.gain).toBeLessThanOrEqual(0.12);
    }
  });

  it('starts a chime asked for mid-chime once the first one ends', async () => {
    const fakeCtx = makeFakeAudioContext('running');
    installFakeAudioContext(fakeCtx);
    const osc = fakeCtx.createOscillator();
    fakeCtx.createOscillator.mockClear();

    await playAttentionChime('public');
    await playAttentionChime('admin');
    const starts = osc.start.mock.calls.map((c: unknown[]) => c[0] as number);
    expect(starts[0]).toBe(10);
    // The admin chime's first note waits for the public bell to finish
    expect(starts[1]).toBeGreaterThanOrEqual(10 + chimeDuration('public'));
  });

  it('resumes a suspended AudioContext before playing', async () => {
    const fakeCtx = makeFakeAudioContext('suspended');
    installFakeAudioContext(fakeCtx);

    expect(await playAttentionChime('turn')).toBe(true);
    expect(fakeCtx.resume).toHaveBeenCalledTimes(1);
  });

  it('unlocks AudioContext on first pointerdown gesture', () => {
    const fakeCtx = makeFakeAudioContext('running');
    const ctorSpy = installFakeAudioContext(fakeCtx);

    const cleanup = setupAudioUnlock();
    window.dispatchEvent(new Event('pointerdown'));
    expect(ctorSpy).toHaveBeenCalledTimes(1);
    cleanup();
  });
});
