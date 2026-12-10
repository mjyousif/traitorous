// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../types/diplomacy';
import {
  DEFAULT_DISPLAY_PREFS,
  type DisplayPrefs,
} from '../utils/displayPrefs';
import { useDisplayPrefs } from './useDisplayPrefs';

const supabase = vi.hoisted(() => ({
  fetchAccountDisplayPrefs: vi.fn(),
  saveAccountDisplayPrefs: vi.fn(),
}));
vi.mock('../lib/supabase', () => supabase);

const STORAGE_KEY = 'traitorous_display_prefs';
const ALICE: AuthUser = {
  id: 'user-alice',
  email: 'alice@example.test',
  displayName: 'Alice',
};
const FLAGS: DisplayPrefs = {
  theme: 'default',
  pieceStyle: 'flags',
  unitMark: 'nato',
  unitSize: 80,
  uiSpacing: 'normal',
  territoryNames: 'full',
  orderButtons: 'symbols',
  cameraPosition: 'top-right',
  smoothZoom: true,
  standingsSort: 'score',
  soundNotifications: true,
  soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
  soundWhen: 'background',
};
const SEATED: DisplayPrefs = {
  theme: 'default',
  pieceStyle: 'seated',
  unitMark: 'letters',
  unitSize: 80,
  uiSpacing: 'normal',
  territoryNames: 'full',
  orderButtons: 'symbols',
  cameraPosition: 'top-right',
  smoothZoom: true,
  standingsSort: 'score',
  soundNotifications: true,
  soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
  soundWhen: 'background',
};

/** A promise the test settles by hand, to hold an account read open. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const storedPrefs = () =>
  JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');

beforeEach(() => {
  localStorage.clear();
  supabase.fetchAccountDisplayPrefs.mockReset();
  supabase.saveAccountDisplayPrefs.mockReset();
  supabase.saveAccountDisplayPrefs.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useDisplayPrefs for a guest', () => {
  it('starts on the defaults when nothing was chosen on this device', () => {
    const { result } = renderHook(() => useDisplayPrefs(null));
    expect(result.current.prefs).toEqual(DEFAULT_DISPLAY_PREFS);
    expect(result.current.saveState).toBe('device');
  });

  it('writes the theme on <html> so portalled modals follow it', () => {
    const { result } = renderHook(() => useDisplayPrefs(null));
    expect(document.documentElement.dataset.theme).toBe('default');
    act(() => result.current.updatePrefs({ theme: '1901' }));
    expect(document.documentElement.dataset.theme).toBe('1901');
  });

  it("starts on this device's saved choice", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FLAGS));
    const { result } = renderHook(() => useDisplayPrefs(null));
    expect(result.current.prefs).toEqual(FLAGS);
  });

  it('replaces an edited or corrupt saved value setting by setting', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ pieceStyle: '3d', unitMark: 'nato' }),
    );
    const { result } = renderHook(() => useDisplayPrefs(null));
    expect(result.current.prefs).toEqual({
      theme: DEFAULT_DISPLAY_PREFS.theme,
      pieceStyle: DEFAULT_DISPLAY_PREFS.pieceStyle,
      unitMark: 'nato',
      unitSize: DEFAULT_DISPLAY_PREFS.unitSize,
      uiSpacing: DEFAULT_DISPLAY_PREFS.uiSpacing,
      territoryNames: DEFAULT_DISPLAY_PREFS.territoryNames,
      orderButtons: DEFAULT_DISPLAY_PREFS.orderButtons,
      cameraPosition: DEFAULT_DISPLAY_PREFS.cameraPosition,
      smoothZoom: DEFAULT_DISPLAY_PREFS.smoothZoom,
      standingsSort: DEFAULT_DISPLAY_PREFS.standingsSort,
      soundNotifications: DEFAULT_DISPLAY_PREFS.soundNotifications,
      soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
      soundWhen: DEFAULT_DISPLAY_PREFS.soundWhen,
    });
  });

  it('applies a change at once, saves it on the device and never on an account', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useDisplayPrefs(null));
    act(() => result.current.updatePrefs({ pieceStyle: 'compact' }));
    expect(result.current.prefs.pieceStyle).toBe('compact');
    expect(storedPrefs()).toEqual({
      ...DEFAULT_DISPLAY_PREFS,
      pieceStyle: 'compact',
    });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(supabase.saveAccountDisplayPrefs).not.toHaveBeenCalled();
    expect(supabase.fetchAccountDisplayPrefs).not.toHaveBeenCalled();
    expect(result.current.saveState).toBe('device');
  });
});

describe('useDisplayPrefs for a signed-in player', () => {
  it("applies the account's choice and keeps a copy on the device", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FLAGS));
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: SEATED,
      error: null,
    });
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    expect(result.current.saveState).toBe('saving');
    await waitFor(() => expect(result.current.saveState).toBe('account'));
    expect(supabase.fetchAccountDisplayPrefs).toHaveBeenCalledWith(ALICE);
    expect(result.current.prefs).toEqual(SEATED);
    expect(storedPrefs()).toEqual(SEATED);
    expect(supabase.saveAccountDisplayPrefs).not.toHaveBeenCalled();
  });

  it("uploads this device's choice to an account that has none", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FLAGS));
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: null,
      error: null,
    });
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(result.current.saveState).toBe('account'));
    expect(supabase.saveAccountDisplayPrefs).toHaveBeenCalledWith(ALICE, FLAGS);
    expect(result.current.prefs).toEqual(FLAGS);
  });

  it('treats a failed account read as unknown, so nothing is overwritten', async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FLAGS));
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: null,
      error: 'network down',
    });
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(result.current.saveState).toBe('failed'));
    expect(supabase.saveAccountDisplayPrefs).not.toHaveBeenCalled();
    expect(result.current.prefs).toEqual(FLAGS);
  });

  it('keeps a change made while the account was being read, and uploads it', async () => {
    const read = deferred<{ prefs: unknown; error: string | null }>();
    supabase.fetchAccountDisplayPrefs.mockReturnValue(read.promise);
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    act(() => result.current.updatePrefs({ unitMark: 'vehicles' }));
    await act(async () => read.resolve({ prefs: SEATED, error: null }));
    expect(result.current.prefs).toEqual({
      ...DEFAULT_DISPLAY_PREFS,
      unitMark: 'vehicles',
    });
    expect(supabase.saveAccountDisplayPrefs).toHaveBeenCalledWith(ALICE, {
      ...DEFAULT_DISPLAY_PREFS,
      unitMark: 'vehicles',
    });
  });

  it('saves a burst of changes to the account once, after a short pause', async () => {
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: SEATED,
      error: null,
    });
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(result.current.saveState).toBe('account'));

    vi.useFakeTimers();
    act(() => result.current.updatePrefs({ pieceStyle: 'flags' }));
    act(() => result.current.updatePrefs({ unitMark: 'nato' }));
    expect(result.current.saveState).toBe('saving');
    expect(storedPrefs()).toEqual(FLAGS);
    act(() => {
      vi.advanceTimersByTime(599);
    });
    expect(supabase.saveAccountDisplayPrefs).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(supabase.saveAccountDisplayPrefs).toHaveBeenCalledTimes(1);
    expect(supabase.saveAccountDisplayPrefs).toHaveBeenCalledWith(ALICE, FLAGS);
    expect(result.current.saveState).toBe('account');
  });

  it('says the account save failed when it did', async () => {
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: SEATED,
      error: null,
    });
    supabase.saveAccountDisplayPrefs.mockResolvedValue({ error: 'denied' });
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(result.current.saveState).toBe('account'));

    vi.useFakeTimers();
    act(() => result.current.updatePrefs({ pieceStyle: 'compact' }));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(result.current.saveState).toBe('failed');
    // The change still applies on this device.
    expect(result.current.prefs.pieceStyle).toBe('compact');
  });
});

describe('useDisplayPrefs when the page closes before the account save', () => {
  it('keeps a change made just before a reload over the older account copy, and uploads it', async () => {
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: SEATED,
      error: null,
    });
    const first = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(first.result.current.saveState).toBe('account'));

    // Pick a theme and reload before the delayed account save runs
    vi.useFakeTimers();
    act(() => first.result.current.updatePrefs({ theme: '1901' }));
    first.unmount();
    vi.useRealTimers();
    expect(supabase.saveAccountDisplayPrefs).not.toHaveBeenCalled();

    const second = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() =>
      expect(second.result.current.saveState).toBe('account'),
    );
    expect(second.result.current.prefs).toEqual({ ...SEATED, theme: '1901' });
    expect(supabase.saveAccountDisplayPrefs).toHaveBeenCalledWith(ALICE, {
      ...SEATED,
      theme: '1901',
    });
  });

  it("lets the account win once the device's change has reached it", async () => {
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: SEATED,
      error: null,
    });
    const first = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(first.result.current.saveState).toBe('account'));
    vi.useFakeTimers();
    act(() => first.result.current.updatePrefs({ theme: '1901' }));
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    vi.useRealTimers();
    first.unmount();

    // Another device has since saved FLAGS to the account
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: FLAGS,
      error: null,
    });
    supabase.saveAccountDisplayPrefs.mockClear();
    const second = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(second.result.current.prefs).toEqual(FLAGS));
    expect(supabase.saveAccountDisplayPrefs).not.toHaveBeenCalled();
  });

  it("does not push one account's unsaved change onto another account", async () => {
    const BOB: AuthUser = {
      id: 'user-bob',
      email: 'bob@example.test',
      displayName: 'Bob',
    };
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: SEATED,
      error: null,
    });
    const first = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(first.result.current.saveState).toBe('account'));
    vi.useFakeTimers();
    act(() => first.result.current.updatePrefs({ theme: '1901' }));
    first.unmount();
    vi.useRealTimers();

    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: FLAGS,
      error: null,
    });
    const second = renderHook(() => useDisplayPrefs(BOB));
    await waitFor(() => expect(second.result.current.prefs).toEqual(FLAGS));
    expect(supabase.saveAccountDisplayPrefs).not.toHaveBeenCalled();
  });

  it('sends the pending save at once when the page is hidden', async () => {
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: SEATED,
      error: null,
    });
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(result.current.saveState).toBe('account'));

    vi.useFakeTimers();
    act(() => result.current.updatePrefs({ theme: '1901' }));
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(supabase.saveAccountDisplayPrefs).toHaveBeenCalledTimes(1);
    expect(supabase.saveAccountDisplayPrefs).toHaveBeenCalledWith(ALICE, {
      ...SEATED,
      theme: '1901',
    });
    // The delayed save does not send it a second time
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    expect(supabase.saveAccountDisplayPrefs).toHaveBeenCalledTimes(1);
  });
});

describe('useDisplayPrefs when the player signs in or out', () => {
  const BOB: AuthUser = {
    id: 'user-bob',
    email: 'bob@example.test',
    displayName: 'Bob',
  };

  it("reads the account's choice when the player signs in after the page has loaded", async () => {
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: SEATED,
      error: null,
    });
    const { result, rerender } = renderHook(
      ({ user }) => useDisplayPrefs(user),
      { initialProps: { user: null as AuthUser | null } },
    );
    expect(supabase.fetchAccountDisplayPrefs).not.toHaveBeenCalled();

    rerender({ user: ALICE });
    await waitFor(() => expect(result.current.saveState).toBe('account'));
    expect(supabase.fetchAccountDisplayPrefs).toHaveBeenCalledWith(ALICE);
    expect(result.current.prefs).toEqual(SEATED);
  });

  it('reads the new account when the player switches accounts', async () => {
    supabase.fetchAccountDisplayPrefs.mockImplementation(
      async (user: AuthUser) => ({
        prefs: user.id === ALICE.id ? SEATED : FLAGS,
        error: null,
      }),
    );
    const { result, rerender } = renderHook(
      ({ user }) => useDisplayPrefs(user),
      { initialProps: { user: ALICE as AuthUser | null } },
    );
    await waitFor(() => expect(result.current.prefs).toEqual(SEATED));

    rerender({ user: BOB });
    await waitFor(() => expect(result.current.prefs).toEqual(FLAGS));
    expect(supabase.fetchAccountDisplayPrefs).toHaveBeenLastCalledWith(BOB);
  });

  it('goes back to saving on the device once the player signs out', async () => {
    supabase.fetchAccountDisplayPrefs.mockResolvedValue({
      prefs: SEATED,
      error: null,
    });
    const { result, rerender } = renderHook(
      ({ user }) => useDisplayPrefs(user),
      { initialProps: { user: ALICE as AuthUser | null } },
    );
    await waitFor(() => expect(result.current.saveState).toBe('account'));

    rerender({ user: null });
    expect(result.current.saveState).toBe('device');
    // The choice stays on show and on this device.
    expect(result.current.prefs).toEqual(SEATED);
    expect(storedPrefs()).toEqual(SEATED);
  });

  it('ignores a read that finishes after the player has switched accounts', async () => {
    const aliceRead = deferred<{ prefs: unknown; error: string | null }>();
    supabase.fetchAccountDisplayPrefs.mockImplementation((user: AuthUser) =>
      user.id === ALICE.id
        ? aliceRead.promise
        : Promise.resolve({ prefs: FLAGS, error: null }),
    );
    const { result, rerender } = renderHook(
      ({ user }) => useDisplayPrefs(user),
      { initialProps: { user: ALICE as AuthUser | null } },
    );
    rerender({ user: BOB });
    await waitFor(() => expect(result.current.prefs).toEqual(FLAGS));

    await act(async () => aliceRead.resolve({ prefs: SEATED, error: null }));
    expect(result.current.prefs).toEqual(FLAGS);
  });
});
